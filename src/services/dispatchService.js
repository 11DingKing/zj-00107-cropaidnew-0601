const { Op } = require("sequelize");
const { Station, Demand, Dispatch, DispatchPlan } = require("../models");
const sequelize = require("../config/database");

const DISTRICT_DISTANCES = {
  "北-南": 85,
  "南-北": 85,
  "北-东": 65,
  "东-北": 65,
  "北-西": 55,
  "西-北": 55,
  "南-东": 75,
  "东-南": 75,
  "南-西": 95,
  "西-南": 95,
  "东-西": 120,
  "西-东": 120,
};

const COUNTY_DISTANCES = {
  "清河县-临西县": 30,
  "临西县-清河县": 30,
  "清河县-南宫市": 55,
  "南宫市-清河县": 55,
  "清河县-故城县": 45,
  "故城县-清河县": 45,
  "清河县-内丘县": 75,
  "内丘县-清河县": 75,
  "临西县-威县": 40,
  "威县-临西县": 40,
  "临西县-临城县": 65,
  "临城县-临西县": 65,
  "南宫市-威县": 35,
  "威县-南宫市": 35,
  "南宫市-故城县": 70,
  "故城县-南宫市": 70,
  "威县-临西县": 40,
  "临西县-威县": 40,
  "故城县-景县": 35,
  "景县-故城县": 35,
  "景县-阜城县": 25,
  "阜城县-景县": 25,
  "内丘县-临城县": 20,
  "临城县-内丘县": 20,
};

const TRANSPORT_CONFIG = {
  COST_PER_KM_PER_TON: 2.5,
  TRUCK_CAPACITY: 30,
  TRUCK_SPEED: 60,
  LOADING_UNLOADING_HOURS: 2,
  LONG_DISTANCE_THRESHOLD: 60,
  SPLIT_THRESHOLD: 80,
};

function calculateDistance(fromStation, toStation) {
  if (fromStation.county === toStation.county) {
    return 15;
  }
  const countyKey = `${fromStation.county}-${toStation.county}`;
  if (COUNTY_DISTANCES[countyKey]) {
    return COUNTY_DISTANCES[countyKey];
  }
  if (fromStation.district === toStation.district) {
    return 50;
  }
  const districtKey = `${fromStation.district}-${toStation.district}`;
  return DISTRICT_DISTANCES[districtKey] || 100;
}

function calculateTransportCost(distance, tons) {
  return distance * tons * TRANSPORT_CONFIG.COST_PER_KM_PER_TON;
}

function calculateEstimatedArrivalHours(distance) {
  const travelHours = (distance * 2) / TRANSPORT_CONFIG.TRUCK_SPEED;
  return travelHours + TRANSPORT_CONFIG.LOADING_UNLOADING_HOURS;
}

function calculateEstimatedCapacity(distance) {
  const roundTripsPerDay = Math.max(
    1,
    Math.floor(8 / ((distance * 2) / TRANSPORT_CONFIG.TRUCK_SPEED + 2)),
  );
  return roundTripsPerDay * TRANSPORT_CONFIG.TRUCK_CAPACITY;
}

function validateDispatch(toStation, tons, checkPreOccupied = true) {
  const available = parseFloat(toStation.available);
  const dailyCapacity = parseFloat(toStation.dailyCapacity);
  const occupied = parseFloat(toStation.occupied || 0);
  const preOccupied = parseFloat(toStation.preOccupied || 0);

  const remainingCapacity =
    dailyCapacity - occupied - (checkPreOccupied ? preOccupied : 0);

  if (tons > remainingCapacity) {
    return {
      valid: false,
      reason: `超出可分配余量：站点可分配${remainingCapacity.toFixed(2)}吨（已用${occupied}吨，待审${preOccupied}吨），申请${tons}吨`,
    };
  }

  if (tons > dailyCapacity) {
    return {
      valid: false,
      reason: `超出日处理能力：站点日处理能力${dailyCapacity}吨，申请${tons}吨`,
    };
  }

  return { valid: true };
}

function getUrgencyScore(demand) {
  const levelScores = { critical: 100, urgent: 50, normal: 10 };
  const daysBonus = Math.max(0, 10 - demand.urgentDays) * 2;
  return levelScores[demand.urgencyLevel] + daysBonus;
}

function getStationComprehensiveScore(station, fromStation, demand) {
  const distance = calculateDistance(fromStation, station);
  const available = parseFloat(station.available);
  const dailyCapacity = parseFloat(station.dailyCapacity);
  const cost = calculateTransportCost(distance, 1);

  let score = 0;

  if (station.district === demand.district) score += 50;
  else if (station.district !== fromStation.district) score -= 30;

  if (station.county === demand.county) score += 30;

  score += (available / dailyCapacity) * 20;

  score -= (distance / 100) * 40;

  score -= (cost / 100) * 10;

  return { score, distance, cost };
}

function generateDispatchItem(
  fromStation,
  toStation,
  tons,
  demand,
  splitGroupId,
  planId,
) {
  const distance = calculateDistance(fromStation, toStation);
  const isCrossDistrict = fromStation.district !== toStation.district;
  const transportCost = calculateTransportCost(distance, tons);
  const costPerTon = transportCost / tons;
  const estimatedCapacity = calculateEstimatedCapacity(distance);
  const estimatedArrivalHours = calculateEstimatedArrivalHours(distance);
  const isLongDistance = distance >= TRANSPORT_CONFIG.LONG_DISTANCE_THRESHOLD;

  const dispatchDate = new Date();
  dispatchDate.setDate(dispatchDate.getDate() + demand.urgentDays);

  let remark = "";
  if (isLongDistance) {
    remark = `【长途调运】运距${distance}公里，预估${estimatedArrivalHours.toFixed(1)}小时到达，运力约${estimatedCapacity.toFixed(0)}吨/天`;
  } else if (isCrossDistrict) {
    remark = `跨${fromStation.district}→${toStation.district}片区调度，运距${distance}公里`;
  } else {
    remark = "同片区调度";
  }

  return {
    demandId: demand.id,
    fromStationId: fromStation.id,
    fromStationName: fromStation.name,
    fromCounty: fromStation.county,
    fromDistrict: fromStation.district,
    toStationId: toStation.id,
    toStationName: toStation.name,
    toCounty: toStation.county,
    toDistrict: toStation.district,
    tons: parseFloat(tons.toFixed(2)),
    deadline: dispatchDate,
    isCrossDistrict,
    distance,
    transportCost: parseFloat(transportCost.toFixed(2)),
    costPerTon: parseFloat(costPerTon.toFixed(2)),
    estimatedCapacity: parseFloat(estimatedCapacity.toFixed(2)),
    estimatedArrivalHours: parseFloat(estimatedArrivalHours.toFixed(1)),
    isLongDistance,
    isSplitDispatch: !!splitGroupId,
    splitGroupId: splitGroupId || null,
    planId: planId || null,
    status: "created",
    remark,
  };
}

function generateDispatchPlan(demand, fromStation, availableStations) {
  let remainingTons = parseFloat(demand.remainingTons);
  const dispatchItems = [];
  const totalTons = remainingTons;

  const sortedStations = availableStations
    .map((station) => {
      const { score, distance, cost } = getStationComprehensiveScore(
        station,
        fromStation,
        demand,
      );
      return { station, score, distance, costPerTon: cost };
    })
    .sort((a, b) => b.score - a.score);

  const splitGroupId = `SPLIT${Date.now().toString().slice(-8)}`;
  const needSplit = remainingTons >= TRANSPORT_CONFIG.SPLIT_THRESHOLD;

  for (const { station, distance, costPerTon } of sortedStations) {
    if (remainingTons <= 0) break;

    const stationAvailable = parseFloat(station.available);
    if (stationAvailable <= 0) continue;

    let assignTons = Math.min(
      remainingTons,
      stationAvailable,
      parseFloat(station.dailyCapacity),
    );

    if (assignTons <= 0) continue;

    const validation = validateDispatch(station, assignTons);
    if (!validation.valid) continue;

    const currentSplitGroupId = needSplit ? splitGroupId : null;
    const dispatchItem = generateDispatchItem(
      fromStation,
      station,
      assignTons,
      demand,
      currentSplitGroupId,
      null,
    );
    dispatchItem.costPerTon = parseFloat(costPerTon.toFixed(2));
    dispatchItems.push(dispatchItem);

    remainingTons -= assignTons;
  }

  const totalCost = dispatchItems.reduce(
    (sum, item) => sum + parseFloat(item.transportCost),
    0,
  );
  const totalDistance = dispatchItems.reduce(
    (sum, item) => sum + parseFloat(item.distance),
    0,
  );
  const stationIds = [
    ...new Set(dispatchItems.map((item) => item.toStationId)),
  ];
  const hasLongDistance = dispatchItems.some((item) => item.isLongDistance);
  const hasSplitDispatch = dispatchItems.some((item) => item.isSplitDispatch);

  const planType = demand.isExternal ? "external" : "normal";

  let summary = `【${planType === "external" ? "省外代烘" : "常规调度"}方案】`;
  summary += `需求${demand.totalTons}吨，拟分配${(totalTons - remainingTons).toFixed(2)}吨，`;
  summary += `涉及${stationIds.length}个站点，`;
  summary += `预估总成本${totalCost.toFixed(2)}元，`;
  summary += `总运距${totalDistance.toFixed(2)}公里，`;
  if (hasLongDistance) summary += "含长途调运，";
  if (hasSplitDispatch) summary += "含拆分调度，";
  if (remainingTons > 0)
    summary += `剩余${remainingTons.toFixed(2)}吨暂无法分配`;

  return {
    demand,
    planType,
    totalTons: parseFloat((totalTons - remainingTons).toFixed(2)),
    remainingTons: parseFloat(remainingTons.toFixed(2)),
    totalCost: parseFloat(totalCost.toFixed(2)),
    totalDistance: parseFloat(totalDistance.toFixed(2)),
    stationCount: stationIds.length,
    hasLongDistance,
    hasSplitDispatch,
    summary,
    dispatchItems,
  };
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

  const remainingTons = parseFloat(demand.remainingTons);
  if (remainingTons <= 0) {
    return { code: 400, message: "需求已全部分配" };
  }

  const availableStations = await Station.findAll({
    where: {
      status: "active",
      available: { [Op.gt]: 0 },
    },
    order: [["available", "DESC"]],
  });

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
      const toStation = await Station.findByPk(item.toStationId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!toStation) {
        await transaction.rollback();
        return { code: 400, message: `站点${item.toStationId}不存在` };
      }

      const validation = validateDispatch(toStation, item.tons, true);
      if (!validation.valid) {
        await transaction.rollback();
        return {
          code: 400,
          message: `站点${toStation.name}：${validation.reason}`,
        };
      }

      toStation.preOccupied =
        parseFloat(toStation.preOccupied || 0) + parseFloat(item.tons);
      await toStation.save({ transaction });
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
        const toStation = await Station.findByPk(dispatch.toStationId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (toStation) {
          toStation.preOccupied = Math.max(
            0,
            parseFloat(toStation.preOccupied || 0) - parseFloat(dispatch.tons),
          );
          await toStation.save({ transaction });
        }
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
      const oldTons = parseFloat(dispatch.tons);
      let newToStationId =
        update.toStationId !== undefined ? update.toStationId : oldToStationId;
      let newTons =
        update.tons !== undefined ? parseFloat(update.tons) : oldTons;

      if (isPreOccupied) {
        if (oldToStationId === newToStationId) {
          const tonsDiff = newTons - oldTons;
          if (tonsDiff !== 0) {
            const station = await Station.findByPk(oldToStationId, {
              transaction,
              lock: transaction.LOCK.UPDATE,
            });
            if (station) {
              if (tonsDiff > 0) {
                const validation = validateDispatch(station, tonsDiff, true);
                if (!validation.valid) {
                  await transaction.rollback();
                  return {
                    code: 400,
                    message: `站点${station.name}：${validation.reason}`,
                  };
                }
              }
              station.preOccupied = Math.max(
                0,
                parseFloat(station.preOccupied || 0) + tonsDiff,
              );
              await station.save({ transaction });
            }
          }
        } else {
          const oldStation = await Station.findByPk(oldToStationId, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (oldStation) {
            oldStation.preOccupied = Math.max(
              0,
              parseFloat(oldStation.preOccupied || 0) - oldTons,
            );
            await oldStation.save({ transaction });
          }

          const newStation = await Station.findByPk(newToStationId, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (!newStation || newStation.status !== "active") {
            await transaction.rollback();
            return { code: 400, message: `站点${newToStationId}无效` };
          }

          const validation = validateDispatch(newStation, newTons, true);
          if (!validation.valid) {
            await transaction.rollback();
            return {
              code: 400,
              message: `站点${newStation.name}：${validation.reason}`,
            };
          }

          newStation.preOccupied =
            parseFloat(newStation.preOccupied || 0) + newTons;
          await newStation.save({ transaction });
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
          const validation = validateDispatch(newStation, newTons, true);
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

        const distance = calculateDistance(fromStation, newStation);
        const isCrossDistrict = fromStation.district !== newStation.district;
        const transportCost = calculateTransportCost(distance, newTons);
        const costPerTon = transportCost / newTons;
        const estimatedCapacity = calculateEstimatedCapacity(distance);
        const estimatedArrivalHours = calculateEstimatedArrivalHours(distance);
        const isLongDistance =
          distance >= TRANSPORT_CONFIG.LONG_DISTANCE_THRESHOLD;

        dispatch.toStationId = newStation.id;
        dispatch.toStationName = newStation.name;
        dispatch.toCounty = newStation.county;
        dispatch.toDistrict = newStation.district;
        dispatch.tons = newTons;
        dispatch.distance = distance;
        dispatch.isCrossDistrict = isCrossDistrict;
        dispatch.transportCost = parseFloat(transportCost.toFixed(2));
        dispatch.costPerTon = parseFloat(costPerTon.toFixed(2));
        dispatch.estimatedCapacity = parseFloat(estimatedCapacity.toFixed(2));
        dispatch.estimatedArrivalHours = parseFloat(
          estimatedArrivalHours.toFixed(1),
        );
        dispatch.isLongDistance = isLongDistance;

        let remark = "";
        if (isLongDistance) {
          remark = `【长途调运】运距${distance}公里，预估${estimatedArrivalHours.toFixed(1)}小时到达，运力约${estimatedCapacity.toFixed(0)}吨/天`;
        } else if (isCrossDistrict) {
          remark = `跨${fromStation.district}→${newStation.district}片区调度，运距${distance}公里`;
        }
        dispatch.remark = remark;
      }

      await dispatch.save({ transaction });
    }

    const updatedDispatches = await Dispatch.findAll({
      where: { planId: plan.id },
      transaction,
    });

    plan.totalTons = parseFloat(
      updatedDispatches
        .reduce((sum, d) => sum + parseFloat(d.tons), 0)
        .toFixed(2),
    );
    plan.totalCost = parseFloat(
      updatedDispatches
        .reduce((sum, d) => sum + parseFloat(d.transportCost), 0)
        .toFixed(2),
    );
    plan.totalDistance = parseFloat(
      updatedDispatches
        .reduce((sum, d) => sum + parseFloat(d.distance), 0)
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
    let remainingTons = parseFloat(demand.remainingTons);

    for (const dispatch of plan.dispatches) {
      const toStation = await Station.findByPk(dispatch.toStationId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const validation = validateDispatch(toStation, dispatch.tons, false);
      if (!validation.valid) {
        await transaction.rollback();
        return {
          code: 400,
          message: `站点${toStation.name}：${validation.reason}`,
        };
      }

      toStation.preOccupied = Math.max(
        0,
        parseFloat(toStation.preOccupied || 0) - parseFloat(dispatch.tons),
      );
      toStation.occupied =
        parseFloat(toStation.occupied) + parseFloat(dispatch.tons);
      await toStation.save({ transaction });

      dispatch.status = "created";
      await dispatch.save({ transaction });

      remainingTons -= parseFloat(dispatch.tons);
    }

    demand.remainingTons = parseFloat(remainingTons.toFixed(2));
    if (remainingTons <= 0) {
      demand.status = "completed";
    } else if (remainingTons < parseFloat(demand.totalTons)) {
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
        const toStation = await Station.findByPk(dispatch.toStationId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (toStation) {
          toStation.preOccupied = Math.max(
            0,
            parseFloat(toStation.preOccupied || 0) - parseFloat(dispatch.tons),
          );
          await toStation.save({ transaction });
        }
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
  const externalDemands = await Demand.findAll({
    where: { isExternal: true },
    include: [{ model: Dispatch, as: "dispatches" }],
  });

  const totalDemandTons = externalDemands.reduce(
    (sum, d) => sum + parseFloat(d.totalTons),
    0,
  );
  const completedDemands = externalDemands.filter(
    (d) => d.status === "completed",
  ).length;
  const pendingDemands = externalDemands.filter(
    (d) => d.status !== "completed",
  ).length;

  const allDispatches = externalDemands.flatMap((d) => d.dispatches);
  const totalDispatchTons = allDispatches.reduce(
    (sum, d) => sum + parseFloat(d.tons),
    0,
  );
  const totalCost = allDispatches.reduce(
    (sum, d) => sum + parseFloat(d.transportCost || 0),
    0,
  );
  const completedDispatches = allDispatches.filter(
    (d) => d.status === "completed",
  ).length;
  const totalActualTons = allDispatches
    .filter((d) => d.status === "completed")
    .reduce((sum, d) => sum + parseFloat(d.actualTons || 0), 0);

  const provinceStats = {};
  for (const demand of externalDemands) {
    const province = demand.externalProvince || "未知";
    if (!provinceStats[province]) {
      provinceStats[province] = {
        demandCount: 0,
        demandTons: 0,
        dispatchCount: 0,
        dispatchTons: 0,
        completedTons: 0,
      };
    }
    provinceStats[province].demandCount++;
    provinceStats[province].demandTons += parseFloat(demand.totalTons);
    provinceStats[province].dispatchCount += demand.dispatches.length;
    provinceStats[province].dispatchTons += demand.dispatches.reduce(
      (sum, d) => sum + parseFloat(d.tons),
      0,
    );
    provinceStats[province].completedTons += demand.dispatches
      .filter((d) => d.status === "completed")
      .reduce((sum, d) => sum + parseFloat(d.actualTons || 0), 0);
  }

  return {
    code: 200,
    data: {
      summary: {
        totalDemands: externalDemands.length,
        completedDemands,
        pendingDemands,
        totalDemandTons: parseFloat(totalDemandTons.toFixed(2)),
        totalDispatches: allDispatches.length,
        completedDispatches,
        totalDispatchTons: parseFloat(totalDispatchTons.toFixed(2)),
        totalActualTons: parseFloat(totalActualTons.toFixed(2)),
        totalCost: parseFloat(totalCost.toFixed(2)),
      },
      byProvince: provinceStats,
      details: externalDemands,
    },
  };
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

  const sortedDemands = demands
    .map((demand) => ({
      demand,
      urgencyScore: getUrgencyScore(demand),
    }))
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
    .map((item) => item.demand);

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
