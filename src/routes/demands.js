const express = require("express");
const router = express.Router();
const { Demand, Dispatch } = require("../models");

router.get("/", async (req, res) => {
  try {
    const { status, urgencyLevel, county, isExternal, externalProvince } =
      req.query;
    const where = {};

    if (status) where.status = status;
    if (urgencyLevel) where.urgencyLevel = urgencyLevel;
    if (county) where.county = county;
    if (isExternal !== undefined) where.isExternal = isExternal === "true";
    if (externalProvince) where.externalProvince = externalProvince;

    const demands = await Demand.findAll({
      where,
      include: [{ model: Dispatch, as: "dispatches" }],
      order: [
        ["urgencyLevel", "ASC"],
        ["urgentDays", "ASC"],
        ["createdAt", "DESC"],
      ],
    });

    res.json({ code: 200, data: demands, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const demand = await Demand.findByPk(req.params.id, {
      include: [{ model: Dispatch, as: "dispatches" }],
    });
    if (!demand) {
      return res.status(404).json({ code: 404, message: "需求不存在" });
    }
    res.json({ code: 200, data: demand, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      county,
      grainType,
      totalTons,
      urgentDays,
      description,
      isExternal,
      externalProvince,
      externalOrg,
    } = req.body;

    if (!county || !grainType || !totalTons || !urgentDays) {
      return res.status(400).json({ code: 400, message: "必填参数缺失" });
    }

    if (isExternal && !externalProvince) {
      return res
        .status(400)
        .json({ code: 400, message: "省外代烘需求请填写来源省份" });
    }

    let urgencyLevel;
    if (urgentDays <= 1) urgencyLevel = "critical";
    else if (urgentDays <= 3) urgencyLevel = "urgent";
    else urgencyLevel = "normal";

    const demand = await Demand.create({
      county,
      grainType,
      totalTons,
      remainingTons: totalTons,
      urgentDays,
      urgencyLevel,
      description,
      isExternal: isExternal || false,
      externalProvince,
      externalOrg,
      status: "pending",
    });

    res.json({ code: 200, data: demand, message: "需求报送成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "报送失败", error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const demand = await Demand.findByPk(req.params.id);
    if (!demand) {
      return res.status(404).json({ code: 404, message: "需求不存在" });
    }

    const { urgentDays } = req.body;
    const updateData = { ...req.body };

    if (urgentDays !== undefined) {
      if (urgentDays <= 1) updateData.urgencyLevel = "critical";
      else if (urgentDays <= 3) updateData.urgencyLevel = "urgent";
      else updateData.urgencyLevel = "normal";
    }

    await demand.update(updateData);
    res.json({ code: 200, data: demand, message: "更新成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "更新失败", error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const demand = await Demand.findByPk(req.params.id);
    if (!demand) {
      return res.status(404).json({ code: 404, message: "需求不存在" });
    }

    const dispatches = await Dispatch.count({ where: { demandId: demand.id } });
    if (dispatches > 0) {
      return res
        .status(400)
        .json({ code: 400, message: "该需求已有调度单，无法删除" });
    }

    await demand.destroy();
    res.json({ code: 200, message: "删除成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "删除失败", error: error.message });
  }
});

module.exports = router;
