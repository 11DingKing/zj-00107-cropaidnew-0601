const express = require("express");
const router = express.Router();
const { DispatchPlan, Dispatch, Demand, Station } = require("../models");
const { Op } = require("sequelize");
const dispatchService = require("../services/dispatchService");

router.get("/", async (req, res) => {
  try {
    const { status, planType, demandId, hasLongDistance, hasSplitDispatch } =
      req.query;
    const where = {};

    if (status) where.status = status;
    if (planType) where.planType = planType;
    if (demandId) where.demandId = demandId;
    if (hasLongDistance !== undefined)
      where.hasLongDistance = hasLongDistance === "true";
    if (hasSplitDispatch !== undefined)
      where.hasSplitDispatch = hasSplitDispatch === "true";

    const plans = await DispatchPlan.findAll({
      where,
      include: [
        {
          model: Demand,
          as: "demand",
          attributes: [
            "county",
            "grainType",
            "totalTons",
            "remainingTons",
            "urgencyLevel",
            "isExternal",
            "externalProvince",
          ],
        },
        {
          model: Dispatch,
          as: "dispatches",
        },
      ],
      order: [["createdAt", "DESC"]],
    });

    res.json({ code: 200, data: plans, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const plan = await DispatchPlan.findByPk(req.params.id, {
      include: [
        {
          model: Demand,
          as: "demand",
        },
        {
          model: Dispatch,
          as: "dispatches",
          include: [
            {
              model: Station,
              as: "fromStation",
              attributes: ["id", "name", "county", "district"],
            },
            {
              model: Station,
              as: "toStation",
              attributes: ["id", "name", "county", "district", "available"],
            },
          ],
        },
      ],
    });

    if (!plan) {
      return res.status(404).json({ code: 404, message: "方案不存在" });
    }

    res.json({ code: 200, data: plan, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.post("/preview/:demandId", async (req, res) => {
  try {
    const result = await dispatchService.previewDispatchPlan(
      req.params.demandId,
    );
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "方案预演失败", error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { demandId, operator } = req.body;

    if (!demandId) {
      return res.status(400).json({ code: 400, message: "需求ID不能为空" });
    }

    const result = await dispatchService.createDispatchPlan(demandId, operator);
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "方案创建失败", error: error.message });
  }
});

router.post("/:id/review", async (req, res) => {
  try {
    const { action, remark, operator } = req.body;

    if (!action) {
      return res.status(400).json({ code: 400, message: "审核操作不能为空" });
    }

    if (!["approve", "reject", "submit"].includes(action)) {
      return res.status(400).json({ code: 400, message: "无效的审核操作" });
    }

    const result = await dispatchService.reviewDispatchPlan(
      req.params.id,
      action,
      remark,
      operator,
    );
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "审核失败", error: error.message });
  }
});

router.put("/:id/items", async (req, res) => {
  try {
    const { dispatches, operator } = req.body;

    if (!dispatches || !Array.isArray(dispatches)) {
      return res
        .status(400)
        .json({ code: 400, message: "调度单列表不能为空" });
    }

    const result = await dispatchService.updateDispatchPlanItems(
      req.params.id,
      dispatches,
      operator,
    );
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "方案更新失败", error: error.message });
  }
});

router.post("/:id/issue", async (req, res) => {
  try {
    const { operator } = req.body;
    const result = await dispatchService.issueDispatchPlan(
      req.params.id,
      operator,
    );
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "方案下发失败", error: error.message });
  }
});

router.post("/:id/cancel", async (req, res) => {
  try {
    const { operator } = req.body;
    const result = await dispatchService.cancelDispatchPlan(
      req.params.id,
      operator,
    );
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "方案取消失败", error: error.message });
  }
});

module.exports = router;
