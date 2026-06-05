const express = require("express");
const router = express.Router();
const { Dispatch, Station, Demand } = require("../models");
const { Op } = require("sequelize");
const sequelize = require("../config/database");
const dispatchService = require("../services/dispatchService");

router.get("/", async (req, res) => {
  try {
    const {
      status,
      fromDistrict,
      toDistrict,
      fromCounty,
      toCounty,
      isCrossDistrict,
      isLongDistance,
      isSplitDispatch,
      planId,
      isExternal,
    } = req.query;
    const where = {};

    if (status) where.status = status;
    if (fromDistrict) where.fromDistrict = fromDistrict;
    if (toDistrict) where.toDistrict = toDistrict;
    if (fromCounty) where.fromCounty = fromCounty;
    if (toCounty) where.toCounty = toCounty;
    if (isCrossDistrict !== undefined)
      where.isCrossDistrict = isCrossDistrict === "true";
    if (isLongDistance !== undefined)
      where.isLongDistance = isLongDistance === "true";
    if (isSplitDispatch !== undefined)
      where.isSplitDispatch = isSplitDispatch === "true";
    if (planId) where.planId = planId;
    if (isExternal !== undefined) {
      const { Demand } = require("../models");
      const { Op } = require("sequelize");
      const externalDemands = await Demand.findAll({
        where: { isExternal: isExternal === "true" },
        attributes: ["id"],
      });
      where.demandId = {
        [Op.in]: externalDemands.map((d) => d.id),
      };
    }

    const dispatches = await Dispatch.findAll({
      where,
      include: [
        {
          model: Demand,
          as: "demand",
          attributes: [
            "county",
            "grainType",
            "totalTons",
            "urgentDays",
            "urgencyLevel",
          ],
        },
      ],
      order: [["createdAt", "DESC"]],
    });

    res.json({ code: 200, data: dispatches, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const dispatch = await Dispatch.findByPk(req.params.id, {
      include: [
        { model: Demand, as: "demand" },
        {
          model: Station,
          as: "fromStation",
          attributes: ["id", "name", "county", "district"],
        },
        {
          model: Station,
          as: "toStation",
          attributes: ["id", "name", "county", "district"],
        },
      ],
    });
    if (!dispatch) {
      return res.status(404).json({ code: 404, message: "调度单不存在" });
    }
    res.json({ code: 200, data: dispatch, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.post("/match/:demandId", async (req, res) => {
  try {
    const result = await dispatchService.matchDemand(req.params.demandId);
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "调度失败", error: error.message });
  }
});

router.post("/match-all", async (req, res) => {
  try {
    const result = await dispatchService.matchAllDemands();
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "批量调度失败", error: error.message });
  }
});

router.post("/:id/accept", async (req, res) => {
  try {
    const dispatch = await Dispatch.findByPk(req.params.id);
    if (!dispatch) {
      return res.status(404).json({ code: 404, message: "调度单不存在" });
    }

    if (dispatch.status !== "created") {
      return res
        .status(400)
        .json({ code: 400, message: "调度单状态不允许承接" });
    }

    dispatch.status = "accepted";
    await dispatch.save();

    res.json({ code: 200, data: dispatch, message: "承接成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "承接失败", error: error.message });
  }
});

router.post("/:id/complete", async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { actualTons, remark } = req.body;
    const dispatch = await Dispatch.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!dispatch) {
      await transaction.rollback();
      return res.status(404).json({ code: 404, message: "调度单不存在" });
    }

    if (!["accepted", "processing"].includes(dispatch.status)) {
      await transaction.rollback();
      return res
        .status(400)
        .json({ code: 400, message: "调度单状态不允许完成" });
    }

    if (actualTons === undefined || actualTons === null) {
      await transaction.rollback();
      return res.status(400).json({ code: 400, message: "请填写实际烘干吨数" });
    }

    const actual = parseFloat(actualTons);
    if (actual < 0) {
      await transaction.rollback();
      return res
        .status(400)
        .json({ code: 400, message: "实际烘干吨数不能为负数" });
    }

    const toStation = await Station.findByPk(dispatch.toStationId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (toStation) {
      const originalTons = parseFloat(dispatch.tons);
      const diff = originalTons - actual;
      toStation.occupied = Math.max(0, parseFloat(toStation.occupied) - diff);
      await toStation.save({ transaction });
    }

    dispatch.actualTons = actual;
    dispatch.completedAt = new Date();
    dispatch.status = "completed";
    if (remark) dispatch.remark = remark;
    await dispatch.save({ transaction });

    const demand = await Demand.findByPk(dispatch.demandId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (demand) {
      const allDispatches = await Dispatch.findAll({
        where: { demandId: demand.id, status: "completed" },
        transaction,
      });
      const totalCompleted = allDispatches.reduce(
        (sum, d) => sum + parseFloat(d.actualTons || 0),
        0,
      );
      demand.remainingTons = Math.max(
        0,
        parseFloat(demand.totalTons) - totalCompleted,
      );
      if (demand.remainingTons <= 0) {
        demand.status = "completed";
      } else {
        demand.status = "partial";
      }
      await demand.save({ transaction });
    }

    await transaction.commit();
    res.json({ code: 200, data: dispatch, message: "烘干完成，调度单已收尾" });
  } catch (error) {
    await transaction.rollback();
    res
      .status(500)
      .json({ code: 500, message: "操作失败", error: error.message });
  }
});

router.post("/:id/cancel", async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const dispatch = await Dispatch.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!dispatch) {
      await transaction.rollback();
      return res.status(404).json({ code: 404, message: "调度单不存在" });
    }

    if (dispatch.status === "completed") {
      await transaction.rollback();
      return res
        .status(400)
        .json({ code: 400, message: "已完成的调度单无法取消" });
    }

    const toStation = await Station.findByPk(dispatch.toStationId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (toStation) {
      toStation.occupied = Math.max(
        0,
        parseFloat(toStation.occupied) - parseFloat(dispatch.tons),
      );
      await toStation.save({ transaction });
    }

    const demand = await Demand.findByPk(dispatch.demandId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (demand) {
      demand.remainingTons =
        parseFloat(demand.remainingTons) + parseFloat(dispatch.tons);
      if (demand.status === "completed") {
        demand.status = "partial";
      }
      if (parseFloat(demand.remainingTons) >= parseFloat(demand.totalTons)) {
        demand.status = "pending";
        demand.remainingTons = demand.totalTons;
      }
      await demand.save({ transaction });
    }

    dispatch.status = "cancelled";
    await dispatch.save({ transaction });

    await transaction.commit();
    res.json({
      code: 200,
      data: dispatch,
      message: "调度单已取消，资源已释放",
    });
  } catch (error) {
    await transaction.rollback();
    res
      .status(500)
      .json({ code: 500, message: "取消失败", error: error.message });
  }
});

module.exports = router;
