const express = require("express");
const router = express.Router();
const { Station, Demand, Dispatch } = require("../models");
const { Op, fn, col, literal } = require("sequelize");
const dispatchService = require("../services/dispatchService");

router.get("/overview", async (req, res) => {
  try {
    const totalStations = await Station.count({ where: { status: "active" } });
    const totalCapacity = await Station.sum("dailyCapacity", {
      where: { status: "active" },
    });
    const totalOccupied = await Station.sum("occupied", {
      where: { status: "active" },
    });
    const totalAvailable = await Station.sum("available", {
      where: { status: "active" },
    });

    const pendingDemands = await Demand.count({
      where: { status: { [Op.in]: ["pending", "partial"] } },
    });
    const totalDemandTons = await Demand.sum("totalTons");
    const remainingDemandTons = await Demand.sum("remainingTons", {
      where: { status: { [Op.in]: ["pending", "partial"] } },
    });

    const totalDispatches = await Dispatch.count();
    const completedDispatches = await Dispatch.count({
      where: { status: "completed" },
    });
    const totalDispatchTons = await Dispatch.sum("tons");
    const totalActualTons = await Dispatch.sum("actualTons", {
      where: { status: "completed" },
    });

    const utilizationRate =
      totalCapacity > 0
        ? ((totalOccupied / totalCapacity) * 100).toFixed(2)
        : 0;

    const gapSolved =
      totalDemandTons && remainingDemandTons
        ? (
            ((totalDemandTons - remainingDemandTons) / totalDemandTons) *
            100
          ).toFixed(2)
        : 0;

    res.json({
      code: 200,
      data: {
        stations: {
          total: totalStations,
          totalCapacity: parseFloat(totalCapacity) || 0,
          totalOccupied: parseFloat(totalOccupied) || 0,
          totalAvailable: parseFloat(totalAvailable) || 0,
          utilizationRate: parseFloat(utilizationRate),
        },
        demands: {
          pending: pendingDemands,
          totalTons: parseFloat(totalDemandTons) || 0,
          remainingTons: parseFloat(remainingDemandTons) || 0,
          gapSolvedRate: parseFloat(gapSolved),
        },
        dispatches: {
          total: totalDispatches,
          completed: completedDispatches,
          totalTons: parseFloat(totalDispatchTons) || 0,
          totalActualTons: parseFloat(totalActualTons) || 0,
        },
      },
      message: "success",
    });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/district-flow", async (req, res) => {
  try {
    const districts = ["北", "南", "东", "西"];
    const result = {};

    for (const district of districts) {
      const outbound = await Dispatch.sum("tons", {
        where: { fromDistrict: district, status: { [Op.ne]: "cancelled" } },
      });

      const inbound = await Dispatch.sum("tons", {
        where: { toDistrict: district, status: { [Op.ne]: "cancelled" } },
      });

      const crossDistrictOut = await Dispatch.sum("tons", {
        where: {
          fromDistrict: district,
          isCrossDistrict: true,
          status: { [Op.ne]: "cancelled" },
        },
      });

      const crossDistrictIn = await Dispatch.sum("tons", {
        where: {
          toDistrict: district,
          isCrossDistrict: true,
          status: { [Op.ne]: "cancelled" },
        },
      });

      const stations = await Station.findAll({
        where: { district, status: "active" },
      });
      const totalCapacity = stations.reduce(
        (sum, s) => sum + parseFloat(s.dailyCapacity),
        0,
      );
      const totalAvailable = stations.reduce(
        (sum, s) => sum + parseFloat(s.available),
        0,
      );

      result[district] = {
        outbound: parseFloat(outbound) || 0,
        inbound: parseFloat(inbound) || 0,
        netFlow: (parseFloat(inbound) || 0) - (parseFloat(outbound) || 0),
        crossDistrictOut: parseFloat(crossDistrictOut) || 0,
        crossDistrictIn: parseFloat(crossDistrictIn) || 0,
        stationCount: stations.length,
        totalCapacity,
        totalAvailable,
        utilizationRate:
          totalCapacity > 0
            ? parseFloat(
                (
                  ((totalCapacity - totalAvailable) / totalCapacity) *
                  100
                ).toFixed(2),
              )
            : 0,
      };
    }

    res.json({ code: 200, data: result, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/station-utilization", async (req, res) => {
  try {
    const stations = await Station.findAll({
      where: { status: "active" },
      order: [
        ["district", "ASC"],
        ["county", "ASC"],
      ],
    });

    const stationStats = stations.map((station) => {
      const capacity = parseFloat(station.dailyCapacity);
      const occupied = parseFloat(station.occupied);
      const available = parseFloat(station.available);

      return {
        id: station.id,
        name: station.name,
        county: station.county,
        district: station.district,
        dailyCapacity: capacity,
        occupied,
        available,
        utilizationRate:
          capacity > 0
            ? parseFloat(((occupied / capacity) * 100).toFixed(2))
            : 0,
        status: station.status,
      };
    });

    const avgUtilization =
      stationStats.length > 0
        ? parseFloat(
            (
              stationStats.reduce((sum, s) => sum + s.utilizationRate, 0) /
              stationStats.length
            ).toFixed(2),
          )
        : 0;

    res.json({
      code: 200,
      data: {
        stations: stationStats,
        averageUtilization: avgUtilization,
        totalStations: stationStats.length,
      },
      message: "success",
    });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/gap-solved", async (req, res) => {
  try {
    const demands = await Demand.findAll({
      include: [
        {
          model: Dispatch,
          as: "dispatches",
          where: { status: { [Op.ne]: "cancelled" } },
          required: false,
        },
      ],
    });

    const demandStats = demands.map((demand) => {
      const totalTons = parseFloat(demand.totalTons);
      const remainingTons = parseFloat(demand.remainingTons);
      const dispatchedTons = totalTons - remainingTons;
      const actualTons = demand.dispatches
        .filter((d) => d.status === "completed")
        .reduce((sum, d) => sum + parseFloat(d.actualTons || 0), 0);

      return {
        id: demand.id,
        county: demand.county,
        grainType: demand.grainType,
        totalTons,
        remainingTons,
        dispatchedTons,
        actualTons,
        urgentDays: demand.urgentDays,
        urgencyLevel: demand.urgencyLevel,
        status: demand.status,
        solveRate:
          totalTons > 0
            ? parseFloat(((dispatchedTons / totalTons) * 100).toFixed(2))
            : 0,
      };
    });

    const totalGap = demandStats.reduce((sum, d) => sum + d.totalTons, 0);
    const totalSolved = demandStats.reduce(
      (sum, d) => sum + d.dispatchedTons,
      0,
    );
    const totalActual = demandStats.reduce((sum, d) => sum + d.actualTons, 0);

    const byUrgency = {
      critical: demandStats.filter((d) => d.urgencyLevel === "critical"),
      urgent: demandStats.filter((d) => d.urgencyLevel === "urgent"),
      normal: demandStats.filter((d) => d.urgencyLevel === "normal"),
    };

    const urgencyStats = {};
    for (const [level, list] of Object.entries(byUrgency)) {
      const total = list.reduce((sum, d) => sum + d.totalTons, 0);
      const solved = list.reduce((sum, d) => sum + d.dispatchedTons, 0);
      urgencyStats[level] = {
        count: list.length,
        totalTons: total,
        solvedTons: solved,
        solveRate:
          total > 0 ? parseFloat(((solved / total) * 100).toFixed(2)) : 0,
      };
    }

    res.json({
      code: 200,
      data: {
        demands: demandStats,
        summary: {
          totalGap,
          totalSolved,
          totalActual,
          overallSolveRate:
            totalGap > 0
              ? parseFloat(((totalSolved / totalGap) * 100).toFixed(2))
              : 0,
        },
        byUrgency: urgencyStats,
      },
      message: "success",
    });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/county-ranking", async (req, res) => {
  try {
    const dispatches = await Dispatch.findAll({
      where: { status: { [Op.ne]: "cancelled" } },
      attributes: ["fromCounty", [fn("SUM", col("tons")), "outboundTons"]],
      group: ["fromCounty"],
    });

    const inboundDispatches = await Dispatch.findAll({
      where: { status: { [Op.ne]: "cancelled" } },
      attributes: ["toCounty", [fn("SUM", col("tons")), "inboundTons"]],
      group: ["toCounty"],
    });

    const countyMap = {};

    for (const d of dispatches) {
      const county = d.getDataValue("fromCounty");
      countyMap[county] = countyMap[county] || {
        county,
        outbound: 0,
        inbound: 0,
      };
      countyMap[county].outbound =
        parseFloat(d.getDataValue("outboundTons")) || 0;
    }

    for (const d of inboundDispatches) {
      const county = d.getDataValue("toCounty");
      countyMap[county] = countyMap[county] || {
        county,
        outbound: 0,
        inbound: 0,
      };
      countyMap[county].inbound =
        parseFloat(d.getDataValue("inboundTons")) || 0;
    }

    const ranking = Object.values(countyMap)
      .map((c) => ({
        ...c,
        netFlow: c.inbound - c.outbound,
        totalFlow: c.inbound + c.outbound,
      }))
      .sort((a, b) => b.totalFlow - a.totalFlow);

    res.json({ code: 200, data: ranking, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/external-ledger", async (req, res) => {
  try {
    const result = await dispatchService.getExternalDispatchStatistics();
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "省外台账统计失败", error: error.message });
  }
});

router.get("/cost-analysis", async (req, res) => {
  try {
    const { startDate, endDate, isExternal } = req.query;
    const where = { status: { [Op.ne]: "cancelled" } };

    if (startDate) where.createdAt = { [Op.gte]: new Date(startDate) };
    if (endDate)
      where.createdAt = {
        ...where.createdAt,
        [Op.lte]: new Date(endDate),
      };

    if (isExternal !== undefined) {
      const externalDemands = await Demand.findAll({
        where: { isExternal: isExternal === "true" },
        attributes: ["id"],
      });
      where.demandId = { [Op.in]: externalDemands.map((d) => d.id) };
    }

    const dispatches = await Dispatch.findAll({
      where,
      include: [
        {
          model: Demand,
          as: "demand",
          attributes: ["isExternal", "externalProvince"],
        },
      ],
    });

    const totalDispatches = dispatches.length;
    const totalTons = dispatches.reduce(
      (sum, d) => sum + parseFloat(d.tons),
      0,
    );
    const totalCost = dispatches.reduce(
      (sum, d) => sum + parseFloat(d.transportCost || 0),
      0,
    );
    const totalDistance = dispatches.reduce(
      (sum, d) => sum + parseFloat(d.distance || 0),
      0,
    );

    const avgCostPerTon = totalTons > 0 ? totalCost / totalTons : 0;
    const avgCostPerTonKm =
      totalTons > 0 && totalDistance > 0
        ? totalCost / (totalTons * totalDistance)
        : 0;

    const byDistanceRange = {
      short: { count: 0, tons: 0, cost: 0 },
      medium: { count: 0, tons: 0, cost: 0 },
      long: { count: 0, tons: 0, cost: 0 },
    };

    for (const d of dispatches) {
      const dist = parseFloat(d.distance || 0);
      const tons = parseFloat(d.tons);
      const cost = parseFloat(d.transportCost || 0);

      if (dist < 30) {
        byDistanceRange.short.count++;
        byDistanceRange.short.tons += tons;
        byDistanceRange.short.cost += cost;
      } else if (dist < 60) {
        byDistanceRange.medium.count++;
        byDistanceRange.medium.tons += tons;
        byDistanceRange.medium.cost += cost;
      } else {
        byDistanceRange.long.count++;
        byDistanceRange.long.tons += tons;
        byDistanceRange.long.cost += cost;
      }
    }

    res.json({
      code: 200,
      data: {
        summary: {
          totalDispatches,
          totalTons: parseFloat(totalTons.toFixed(2)),
          totalCost: parseFloat(totalCost.toFixed(2)),
          totalDistance: parseFloat(totalDistance.toFixed(2)),
          avgCostPerTon: parseFloat(avgCostPerTon.toFixed(2)),
          avgCostPerTonKm: parseFloat(avgCostPerTonKm.toFixed(4)),
        },
        byDistanceRange,
        details: dispatches,
      },
      message: "success",
    });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "成本分析失败", error: error.message });
  }
});

module.exports = router;
