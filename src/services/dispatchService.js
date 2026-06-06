const { Op } = require("sequelize");
const { Station, Demand, Dispatch, DispatchPlan } = require("../models");
const sequelize = require("../config/database");
const capacityLedger = require("./capacityLedger");
const matchEngine = require("./matchEngine");
const statisticsAggregator = require("./statisticsAggregator");

const {
  calculateDistance,
  calculateTransportCost,
  calculateEstimatedArrivalHours,
  calculateEstimatedCapacity,
  getUrgencyScore,
  TRANSPORT_CONFIG,
} = matchEngine;

function validateDispatch(toStation, tons, checkPreOccupied = true) {
  return capacityLedger.validateCapacity(toStation, tons, { checkPreOccupied });
}

function getStationComprehensiveScore(station, fromStation, demand) {
  const result = matchEngine.scoreStation(station, fromStation, demand);
  return {
    score: result.score,
    distance: result.distance,
    cost: result.costPerTon,
  };
}

function generateDispatchPlan(demand, fromStation, availableStations) {
  return matchEngine.matchDemandToStations(
    demand,
    fromStation,
    availableStations,
  );
}

async function getOrCreateFromStation(demand) {
  const fromStation = await Station.findOne({
    where: { county: demand.county, status: "active" },
  });
  if (fromStation) return fromStation;

  return await Station.findOne({
    where: { district: demand.district, status: "active" },
  });
}

async function previewDispatchPlan(demandId) {
  const demand = await Demand.findByPk(demandId);
  if (!demand) {
    return { code: 404, message: "需求不存在" };
  }

  if (demand.status === "completed") {
    return { code: 400, message: "需求已完成，无需调度" };
  }

  const remainingTons = capacityLedger.parseNum(demand.remainingTons);
  if (remainingTons <= 0) {
    return { code: 400, message: "需求已全部分配" };
  }

  const availableStations =
    await capacityLedger.getActiveStationsWithAvailable(0);

  if (availableStations.length === 0) {
    return { code: 400, message: "当前没有可用的烘干站点" };
  }

  const fromStation = await getOrCreateFromStation(demand);
  if (!fromStation) {
    return { code: 400, message: "找不到调出方站点" };
  }

  const planData = generateDispatchPlan(demand, fromStation, availableStations);

  return {
    code: 200,
    message: "方案预演成功",
    data: planData,
  };
}

async function createDispatchPlan(demandId, operator) {
  const existingPlan = await DispatchPlan.findOne({
    where: {
      demandId,
      status: { [Op.in]: ["draft", "reviewing", "approved"] },
    },
  });

  if (existingPlan) {
    return {
      code: 400,
      message: "该需求已有待处理的调度方案，请先处理现有方案",
    };
  }

  const previewResult = await previewDispatchPlan(demandId);
  if (previewResult.code !== 200) {
    return previewResult;
  }

  const planData = previewResult.data;
  const transaction = await sequelize.transaction();

  try {
    for (const item of planData.dispatchItems) {
      const result = await capacityLedger.reservePreOccupied(
        item.toStationId,
        item.tons,
        transaction,
      );
      if (!result.valid) {
        await transaction.rollback();
        return {
          code: 400,
          message: `站点${item.toStationName || item.toStationId}：${result.reason}`,
        };
      }
    }

    const plan = await DispatchPlan.create(
      {
        planNo: `PLAN${Date.now().toString().slice(-8)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        demandId: planData.demand.id,
        planType: planData.planType,
        status: "draft",
        totalTons: planData.totalTons,
        totalCost: planData.totalCost,
        totalDistance: planData.totalDistance,
        stationCount: planData.stationCount,
        hasLongDistance: planData.hasLongDistance,
        hasSplitDispatch: planData.hasSplitDispatch,
        summary: planData.summary,
        createdBy: operator || "system",
      },
      { transaction },
    );

    for (const item of planData.dispatchItems) {
      item.planId = plan.id;
      item.dispatchNo = `DISP${Date.now().toString().slice(-8)}${String(planData.dispatchItems.indexOf(item) + 1).padStart(3, "0")}`;
      await Dispatch.create(item, { transaction });
    }

    await transaction.commit();

    const fullPlan = await DispatchPlan.findByPk(plan.id, {
      include: [
        { model: Dispatch, as: "dispatches" },
        { model: Demand, as: "demand" },
      ],
    });

    return {
      code: 200,
      message: "方案创建成功，待审核",
      data: fullPlan,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function reviewDispatchPlan(planId, action, remark, operator) {
  const transaction = await sequelize.transaction();

  try {
    const plan = await DispatchPlan.findByPk(planId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [{ model: Dispatch, as: "dispatches" }],
    });

    if (!plan) {
      await transaction.rollback();
      return { code: 404, message: "方案不存在" };
    }

    if (!["draft", "reviewing"].includes(plan.status)) {
      await transaction.rollback();
      return { code: 400, message: "方案状态不允许审核" };
    }

    if (action === "approve") {
      plan.status = "approved";
    } else if (action === "reject") {
      plan.status = "rejected";
      for (const dispatch of plan.dispatches) {
        await capacityLedger.releasePreOccupied(
          dispatch.toStationId,
          dispatch.tons,
          transaction,
        );
      }
    } else if (action === "submit") {
      plan.status = "reviewing";
    } else {
      await transaction.rollback();
      return { code: 400, message: "无效的审核操作" };
    }

    plan.reviewRemark = remark;
    plan.reviewedBy = operator;
    plan.reviewedAt = new Date();

    await plan.save({ transaction });
    await transaction.commit();

    return {
      code: 200,
      message: `方案${action === "approve" ? "已通过" : action === "reject" ? "已驳回" : "已提交审核"}`,
      data: plan,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function updateDispatchPlanItems(planId, dispatchUpdates, operator) {
  const transaction = await sequelize.transaction();

  try {
    const plan = await DispatchPlan.findByPk(planId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [{ model: Dispatch, as: "dispatches" }],
    });

    if (!plan) {
      await transaction.rollback();
      return { code: 404, message: "方案不存在" };
    }

    if (!["draft", "rejected", "approved"].includes(plan.status)) {
      await transaction.rollback();
      return { code: 400, message: "方案状态不允许修改" };
    }

    const isPreOccupied = ["draft", "approved"].includes(plan.status);

    for (const update of dispatchUpdates) {
      const dispatch = plan.dispatches.find((d) => d.id === update.id);
      if (!dispatch) continue;

      const oldToStationId = dispatch.toStationId;
      const oldTons = capacityLedger.parseNum(dispatch.tons);
      let newToStationId =
        update.toStationId !== undefined ? update.toStationId : oldToStationId;
      let newTons =
        update.tons !== undefined
          ? capacityLedger.parseNum(update.tons)
          : oldTons;

      if (isPreOccupied) {
        if (oldToStationId === newToStationId) {
          const adjustResult = await capacityLedger.adjustPreOccupied(
            oldToStationId,
            oldTons,
            newTons,
            transaction,
          );
          if (!adjustResult.valid) {
            await transaction.rollback();
            return {
              code: 400,
              message: adjustResult.reason || "预占用调整失败",
            };
          }
        } else {
          await capacityLedger.releasePreOccupied(
            oldToStationId,
            oldTons,
            transaction,
          );

          const newStation = await Station.findByPk(newToStationId, {
            transaction,
          });
          if (!newStation || newStation.status !== "active") {
            await transaction.rollback();
            return { code: 400, message: `站点${newToStationId}无效` };
          }

          const reserveResult = await capacityLedger.reservePreOccupied(
            newToStationId,
            newTons,
            transaction,
          );
          if (!reserveResult.valid) {
            await transaction.rollback();
            return {
              code: 400,
              message: `站点${newStation.name}：${reserveResult.reason}`,
            };
          }
        }
      }

      if (update.toStationId !== undefined || update.tons !== undefined) {
        const demand = await Demand.findByPk(plan.demandId, { transaction });
        const fromStation = await Station.findByPk(dispatch.fromStationId, {
          transaction,
        });
        const newStation = await Station.findByPk(newToStationId, {
          transaction,
        });

        if (!newStation || newStation.status !== "active") {
          await transaction.rollback();
          return { code: 400, message: `站点${newToStationId}无效` };
        }

        if (!isPreOccupied) {
          const validation = capacityLedger.validateCapacity(
            newStation,
            newTons,
            {
              checkPreOccupied: true,
            },
          );
          if (!validation.valid) {
            await transaction.rollback();
            return {
              code: 400,
              message: `站点${newStation.name}：${validation.reason}`,
            };
          }
        }

        if (newTons <= 0) {
          await transaction.rollback();
          return { code: 400, message: "吨数必须大于0" };
        }

        const item = matchEngine.buildDispatchItem(
          fromStation,
          newStation,
          newTons,
          demand,
          { splitGroupId: dispatch.splitGroupId, planId: dispatch.planId },
        );

        dispatch.toStationId = newStation.id;
        dispatch.toStationName = newStation.name;
        dispatch.toCounty = newStation.county;
        dispatch.toDistrict = newStation.district;
        dispatch.tons = newTons;
        dispatch.distance = item.distance;
        dispatch.isCrossDistrict = item.isCrossDistrict;
        dispatch.transportCost = item.transportCost;
        dispatch.costPerTon = item.costPerTon;
        dispatch.estimatedCapacity = item.estimatedCapacity;
        dispatch.estimatedArrivalHours = item.estimatedArrivalHours;
        dispatch.isLongDistance = item.isLongDistance;
        dispatch.remark = item.remark;
      }

      await dispatch.save({ transaction });
    }

    const updatedDispatches = await Dispatch.findAll({
      where: { planId: plan.id },
      transaction,
    });

    plan.totalTons = capacityLedger.parseNum(
      updatedDispatches
        .reduce((sum, d) => sum + capacityLedger.parseNum(d.tons), 0)
        .toFixed(2),
    );
    plan.totalCost = capacityLedger.parseNum(
      updatedDispatches
        .reduce((sum, d) => sum + capacityLedger.parseNum(d.transportCost), 0)
        .toFixed(2),
    );
    plan.totalDistance = capacityLedger.parseNum(
      updatedDispatches
        .reduce((sum, d) => sum + capacityLedger.parseNum(d.distance), 0)
        .toFixed(2),
    );
    plan.stationCount = new Set(
      updatedDispatches.map((d) => d.toStationId),
    ).size;
    plan.hasLongDistance = updatedDispatches.some((d) => d.isLongDistance);
    plan.hasSplitDispatch = updatedDispatches.some((d) => d.isSplitDispatch);
    plan.status = "draft";

    await plan.save({ transaction });
    await transaction.commit();

    const fullPlan = await DispatchPlan.findByPk(plan.id, {
      include: [
        { model: Dispatch, as: "dispatches" },
        { model: Demand, as: "demand" },
      ],
    });

    return {
      code: 200,
      message: "方案已更新",
      data: fullPlan,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function issueDispatchPlan(planId, operator) {
  const transaction = await sequelize.transaction();

  try {
    const plan = await DispatchPlan.findByPk(planId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [
        { model: Dispatch, as: "dispatches" },
        { model: Demand, as: "demand" },
      ],
    });

    if (!plan) {
      await transaction.rollback();
      return { code: 404, message: "方案不存在" };
    }

    if (plan.status !== "approved") {
      await transaction.rollback();
      return { code: 400, message: "方案未通过审核，无法下发" };
    }

    const demand = plan.demand;
    let remainingTons = capacityLedger.parseNum(demand.remainingTons);

    for (const dispatch of plan.dispatches) {
      const result = await capacityLedger.transferPreToOccupied(
        dispatch.toStationId,
        dispatch.tons,
        transaction,
      );
      if (!result.valid) {
        await transaction.rollback();
        return {
          code: 400,
          message: result.reason || "产能转移失败",
        };
      }

      dispatch.status = "created";
      await dispatch.save({ transaction });

      remainingTons -= capacityLedger.parseNum(dispatch.tons);
    }

    demand.remainingTons = capacityLedger.parseNum(remainingTons.toFixed(2));
    if (remainingTons <= 0) {
      demand.status = "completed";
    } else if (remainingTons < capacityLedger.parseNum(demand.totalTons)) {
      demand.status = "partial";
    }
    await demand.save({ transaction });

    plan.status = "issued";
    plan.issuedBy = operator;
    plan.issuedAt = new Date();
    await plan.save({ transaction });

    await transaction.commit();

    return {
      code: 200,
      message: `方案已下发，共${plan.dispatches.length}张调度单，${plan.totalTons}吨已分配`,
      data: plan,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function cancelDispatchPlan(planId, operator) {
  const transaction = await sequelize.transaction();

  try {
    const plan = await DispatchPlan.findByPk(planId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [{ model: Dispatch, as: "dispatches" }],
    });

    if (!plan) {
      await transaction.rollback();
      return { code: 404, message: "方案不存在" };
    }

    if (plan.status === "issued") {
      await transaction.rollback();
      return { code: 400, message: "已下发的方案无法取消，请先取消调度单" };
    }

    if (["draft", "reviewing", "approved"].includes(plan.status)) {
      for (const dispatch of plan.dispatches) {
        await capacityLedger.releasePreOccupied(
          dispatch.toStationId,
          dispatch.tons,
          transaction,
        );
      }
    }

    plan.status = "cancelled";
    await plan.save({ transaction });

    for (const dispatch of plan.dispatches) {
      dispatch.status = "cancelled";
      dispatch.distance = 0;
      dispatch.estimatedArrivalHours = 0;
      dispatch.estimatedCapacity = 0;
      dispatch.transportCost = 0;
      dispatch.costPerTon = 0;
      dispatch.isLongDistance = false;
      dispatch.isCrossDistrict = false;
      dispatch.remark = "";
      await dispatch.save({ transaction });
    }

    await transaction.commit();

    return {
      code: 200,
      message: "方案已取消",
      data: plan,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function getExternalDispatchStatistics() {
  const ledger = await statisticsAggregator.getExternalDispatchLedger();
  return { code: 200, data: ledger };
}

async function matchDemand(demandId) {
  const result = await createDispatchPlan(demandId, "system_auto");
  if (result.code !== 200) return result;

  const planId = result.data.id;
  await reviewDispatchPlan(planId, "approve", "系统自动审核", "system_auto");
  return await issueDispatchPlan(planId, "system_auto");
}

async function matchAllDemands() {
  const demands = await Demand.findAll({
    where: { status: { [Op.in]: ["pending", "partial"] } },
  });

  const sortedDemands = matchEngine.sortDemandsByUrgency(demands);

  const results = [];
  for (const demand of sortedDemands) {
    const result = await matchDemand(demand.id);
    results.push(result);
  }

  return {
    code: 200,
    message: `批量调度完成，处理${results.length}条需求`,
    data: results,
  };
}

module.exports = {
  validateDispatch,
  calculateDistance,
  calculateTransportCost,
  calculateEstimatedArrivalHours,
  calculateEstimatedCapacity,
  getUrgencyScore,
  getStationComprehensiveScore,
  generateDispatchPlan,
  previewDispatchPlan,
  createDispatchPlan,
  reviewDispatchPlan,
  updateDispatchPlanItems,
  issueDispatchPlan,
  cancelDispatchPlan,
  getExternalDispatchStatistics,
  matchDemand,
  matchAllDemands,
  TRANSPORT_CONFIG,
};
