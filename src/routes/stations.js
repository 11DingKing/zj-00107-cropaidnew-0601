const express = require("express");
const router = express.Router();
const { Station } = require("../models");
const { Op } = require("sequelize");

router.get("/", async (req, res) => {
  try {
    const { district, county, status, hasAvailable } = req.query;
    const where = {};

    if (district) where.district = district;
    if (county) where.county = county;
    if (status) where.status = status;
    if (hasAvailable === "true") {
      where.available = { [Op.gt]: 0 };
    }

    const stations = await Station.findAll({
      where,
      order: [
        ["district", "ASC"],
        ["county", "ASC"],
      ],
    });
    res.json({ code: 200, data: stations, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const station = await Station.findByPk(req.params.id);
    if (!station) {
      return res.status(404).json({ code: 404, message: "站点不存在" });
    }
    res.json({ code: 200, data: station, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "查询失败", error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      name,
      county,
      district,
      dailyCapacity,
      occupied = 0,
      location,
    } = req.body;

    if (!name || !county || !district || !dailyCapacity) {
      return res.status(400).json({ code: 400, message: "必填参数缺失" });
    }

    const station = await Station.create({
      name,
      county,
      district,
      dailyCapacity,
      occupied,
      location,
      available: dailyCapacity - occupied,
    });

    res.json({ code: 200, data: station, message: "创建成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "创建失败", error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const station = await Station.findByPk(req.params.id);
    if (!station) {
      return res.status(404).json({ code: 404, message: "站点不存在" });
    }

    const { dailyCapacity, occupied } = req.body;
    const updateData = { ...req.body };

    if (dailyCapacity !== undefined && occupied !== undefined) {
      updateData.available = dailyCapacity - occupied;
    } else if (dailyCapacity !== undefined) {
      updateData.available = dailyCapacity - station.occupied;
    } else if (occupied !== undefined) {
      updateData.available = station.dailyCapacity - occupied;
    }

    await station.update(updateData);
    res.json({ code: 200, data: station, message: "更新成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "更新失败", error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const station = await Station.findByPk(req.params.id);
    if (!station) {
      return res.status(404).json({ code: 404, message: "站点不存在" });
    }
    await station.destroy();
    res.json({ code: 200, message: "删除成功" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "删除失败", error: error.message });
  }
});

module.exports = router;
