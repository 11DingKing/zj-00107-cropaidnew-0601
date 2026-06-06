const { Op, fn, col } = require("sequelize");
const { Station, Demand, Dispatch } = require("../models");
const capacityLedger = require("./capacityLedger");
const matchEngine = require("./matchEngine");

const parseNum = matchEngine.parseNum;

const VALID_DISTRICTS = ["北", "南", "东", "西"];

function buildDispatchFilters(options = {}) {
  const {
    excludeCancelled = true,
    status,
    startDate,
    endDate,
    isExternal,
  } = options;
  const where = {};

  if (excludeCancelled) {
    where.status = { [Op.ne]: "cancelled" };
  }
  if (status) {
    where.status = status;
  }
  if (startDate) {
    where.createdAt = { [Op.gte]: new Date(startDate) };
  }
  if (endDate) {
    where.createdAt = {
      ...where.createdAt,
      [Op.lte]: new Date(endDate),
    };
  }
  return where;
}

async function getOverview() {
  const cap = await capacityLedger.getOverallCapacitySummary();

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
    cap.totalCapacity > 0
      ? ((cap.totalOccupied / cap.totalCapacity) * 100).toFixed(2)
      : 0;

  const gapSolved =
    totalDemandTons && remainingDemandTons
      ? (
          ((totalDemandTons - remainingDemandTons) / totalDemandTons) *
          100
        ).toFixed(2)
      : 0;

  return {
    stations: {
      total: cap.stationCount,
      totalCapacity: parseNum(cap.totalCapacity),
      totalOccupied: parseNum(cap.totalOccupied),
      totalAvailable: parseNum(cap.totalAvailable),
      utilizationRate: parseNum(utilizationRate),
    },
    demands: {
      pending: pendingDemands,
      totalTons: parseNum(totalDemandTons) || 0,
      remainingTons: parseNum(remainingDemandTons) || 0,
      gapSolvedRate: parseNum(gapSolved),
    },
    dispatches: {
      total: totalDispatches,
      completed: completedDispatches,
      totalTons: parseNum(totalDispatchTons) || 0,
      totalActualTons: parseNum(totalActualTons) || 0,
    },
  };
}

async function getDistrictFlows() {
  const result = {};
  const dispatchWhere = { status: { [Op.ne]: "cancelled" } };

  for (const district of VALID_DISTRICTS) {
    const outbound = await Dispatch.sum("tons", {
      where: { ...dispatchWhere, fromDistrict: district },
    });

    const inbound = await Dispatch.sum("tons", {
      where: { ...dispatchWhere, toDistrict: district },
    });

    const crossDistrictOut = await Dispatch.sum("tons", {
      where: {
        ...dispatchWhere,
        fromDistrict: district,
        isCrossDistrict: true,
      },
    });

    const crossDistrictIn = await Dispatch.sum("tons", {
      where: { ...dispatchWhere, toDistrict: district, isCrossDistrict: true },
    });

    const cap = await capacityLedger.getDistrictCapacitySummary(district);

    result[district] = {
      outbound: parseNum(outbound) || 0,
      inbound: parseNum(inbound) || 0,
      netFlow: (parseNum(inbound) || 0) - (parseNum(outbound) || 0),
      crossDistrictOut: parseNum(crossDistrictOut) || 0,
      crossDistrictIn: parseNum(crossDistrictIn) || 0,
      stationCount: cap.stationCount,
      totalCapacity: cap.totalCapacity,
      totalAvailable: cap.totalAvailable,
      totalOccupied: cap.totalOccupied,
      totalPreOccupied: cap.totalPreOccupied,
      totalGap: cap.totalGap,
      utilizationRate: cap.utilizationRate,
    };
  }

  return result;
}

async function getStationUtilizationList() {
  const stations = await Station.findAll({
    where: { status: "active" },
    order: [
      ["district", "ASC"],
      ["county", "ASC"],
    ],
  });

  const list = stations.map((station) => {
    const capacity = parseNum(station.dailyCapacity);
    const occupied = parseNum(station.occupied);
    const available = parseNum(station.available);
    return {
      id: station.id,
      name: station.name,
      county: station.county,
      district: station.district,
      dailyCapacity: capacity,
      occupied,
      preOccupied: parseNum(station.preOccupied),
      available,
      utilizationRate:
        capacity > 0 ? parseNum(((occupied / capacity) * 100).toFixed(2)) : 0,
      status: station.status,
    };
  });

  const avgUtilization =
    list.length > 0
      ? parseNum(
          (
            list.reduce((sum, s) => sum + s.utilizationRate, 0) / list.length
          ).toFixed(2),
        )
      : 0;

  return {
    stations: list,
    averageUtilization: avgUtilization,
    totalStations: list.length,
  };
}

async function getGapSolvedByDemand() {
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
    const totalTons = parseNum(demand.totalTons);
    const remainingTons = parseNum(demand.remainingTons);
    const dispatchedTons = totalTons - remainingTons;
    const actualTons = demand.dispatches
      .filter((d) => d.status === "completed")
      .reduce((sum, d) => sum + parseNum(d.actualTons || 0), 0);

    return {
      id: demand.id,
      county: demand.county,
      district: demand.district,
      grainType: demand.grainType,
      totalTons,
      remainingTons,
      dispatchedTons,
      actualTons,
      urgentDays: demand.urgentDays,
      urgencyLevel: demand.urgencyLevel,
      status: demand.status,
      isExternal: !!demand.isExternal,
      solveRate:
        totalTons > 0
          ? parseNum(((dispatchedTons / totalTons) * 100).toFixed(2))
          : 0,
    };
  });

  const totalGap = demandStats.reduce((sum, d) => sum + d.totalTons, 0);
  const totalSolved = demandStats.reduce((sum, d) => sum + d.dispatchedTons, 0);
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
      solveRate: total > 0 ? parseNum(((solved / total) * 100).toFixed(2)) : 0,
    };
  }

  return {
    demands: demandStats,
    summary: {
      totalGap,
      totalSolved,
      totalActual,
      overallSolveRate:
        totalGap > 0
          ? parseNum(((totalSolved / totalGap) * 100).toFixed(2))
          : 0,
    },
    byUrgency: urgencyStats,
  };
}

async function getCountyFlowRanking() {
  const dispatchWhere = { status: { [Op.ne]: "cancelled" } };

  const outDispatches = await Dispatch.findAll({
    where: dispatchWhere,
    attributes: ["fromCounty", [fn("SUM", col("tons")), "outboundTons"]],
    group: ["fromCounty"],
  });

  const inDispatches = await Dispatch.findAll({
    where: dispatchWhere,
    attributes: ["toCounty", [fn("SUM", col("tons")), "inboundTons"]],
    group: ["toCounty"],
  });

  const countyMap = {};

  for (const d of outDispatches) {
    const county = d.getDataValue("fromCounty");
    countyMap[county] = countyMap[county] || {
      county,
      outbound: 0,
      inbound: 0,
    };
    countyMap[county].outbound = parseNum(d.getDataValue("outboundTons")) || 0;
  }

  for (const d of inDispatches) {
    const county = d.getDataValue("toCounty");
    countyMap[county] = countyMap[county] || {
      county,
      outbound: 0,
      inbound: 0,
    };
    countyMap[county].inbound = parseNum(d.getDataValue("inboundTons")) || 0;
  }

  return Object.values(countyMap)
    .map((c) => ({
      ...c,
      netFlow: c.inbound - c.outbound,
      totalFlow: c.inbound + c.outbound,
    }))
    .sort((a, b) => b.totalFlow - a.totalFlow);
}

async function getExternalDispatchLedger() {
  const externalDemands = await Demand.findAll({
    where: { isExternal: true },
    include: [{ model: Dispatch, as: "dispatches" }],
  });

  const totalDemandTons = externalDemands.reduce(
    (sum, d) => sum + parseNum(d.totalTons),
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
    (sum, d) => sum + parseNum(d.tons),
    0,
  );
  const totalCost = allDispatches.reduce(
    (sum, d) => sum + parseNum(d.transportCost || 0),
    0,
  );
  const completedDispatches = allDispatches.filter(
    (d) => d.status === "completed",
  ).length;
  const totalActualTons = allDispatches
    .filter((d) => d.status === "completed")
    .reduce((sum, d) => sum + parseNum(d.actualTons || 0), 0);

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
    provinceStats[province].demandTons += parseNum(demand.totalTons);
    provinceStats[province].dispatchCount += demand.dispatches.length;
    provinceStats[province].dispatchTons += demand.dispatches.reduce(
      (sum, d) => sum + parseNum(d.tons),
      0,
    );
    provinceStats[province].completedTons += demand.dispatches
      .filter((d) => d.status === "completed")
      .reduce((sum, d) => sum + parseNum(d.actualTons || 0), 0);
  }

  return {
    summary: {
      totalDemands: externalDemands.length,
      completedDemands,
      pendingDemands,
      totalDemandTons: parseNum(totalDemandTons.toFixed(2)),
      totalDispatches: allDispatches.length,
      completedDispatches,
      totalDispatchTons: parseNum(totalDispatchTons.toFixed(2)),
      totalActualTons: parseNum(totalActualTons.toFixed(2)),
      totalCost: parseNum(totalCost.toFixed(2)),
    },
    byProvince: provinceStats,
    details: externalDemands,
  };
}

async function getCostAnalysis(options = {}) {
  const { startDate, endDate, isExternal } = options;
  const where = buildDispatchFilters({ startDate, endDate });

  if (isExternal !== undefined) {
    const externalDemands = await Demand.findAll({
      where: { isExternal: isExternal === true },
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
  const totalTons = dispatches.reduce((sum, d) => sum + parseNum(d.tons), 0);
  const totalCost = dispatches.reduce(
    (sum, d) => sum + parseNum(d.transportCost || 0),
    0,
  );
  const totalDistance = dispatches.reduce(
    (sum, d) => sum + parseNum(d.distance || 0),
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
    const dist = parseNum(d.distance || 0);
    const tons = parseNum(d.tons);
    const cost = parseNum(d.transportCost || 0);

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

  return {
    summary: {
      totalDispatches,
      totalTons: parseNum(totalTons.toFixed(2)),
      totalCost: parseNum(totalCost.toFixed(2)),
      totalDistance: parseNum(totalDistance.toFixed(2)),
      avgCostPerTon: parseNum(avgCostPerTon.toFixed(2)),
      avgCostPerTonKm: parseNum(avgCostPerTonKm.toFixed(4)),
    },
    byDistanceRange,
    details: dispatches,
  };
}

module.exports = {
  VALID_DISTRICTS,
  getOverview,
  getDistrictFlows,
  getStationUtilizationList,
  getGapSolvedByDemand,
  getCountyFlowRanking,
  getExternalDispatchLedger,
  getCostAnalysis,
};
