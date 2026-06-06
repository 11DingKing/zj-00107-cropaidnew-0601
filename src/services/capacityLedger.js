const { Station } = require("../models");
const { Op } = require("sequelize");

function parseNum(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function getStationNumbers(station) {
  return {
    dailyCapacity: parseNum(station.dailyCapacity),
    occupied: parseNum(station.occupied),
    preOccupied: parseNum(station.preOccupied),
    available: parseNum(station.available),
  };
}

function computeAvailable(station) {
  const { dailyCapacity, occupied, preOccupied } = getStationNumbers(station);
  return parseNum((dailyCapacity - occupied - preOccupied).toFixed(2));
}

function validateCapacity(station, tons, options = {}) {
  const { checkPreOccupied = true, checkDailyCapacity = true } = options;
  const { dailyCapacity, occupied, preOccupied } = getStationNumbers(station);
  const tonsNum = parseNum(tons);

  if (tonsNum <= 0) {
    return { valid: false, reason: "吨数必须大于0" };
  }

  if (checkDailyCapacity && tonsNum > dailyCapacity) {
    return {
      valid: false,
      reason: `超出日处理能力：站点日处理能力${dailyCapacity.toFixed(2)}吨，申请${tonsNum.toFixed(2)}吨`,
    };
  }

  const remainingCapacity = dailyCapacity - occupied - (checkPreOccupied ? preOccupied : 0);
  if (tonsNum > remainingCapacity) {
    return {
      valid: false,
      reason: `超出可分配余量：站点可分配${remainingCapacity.toFixed(2)}吨（已用${occupied.toFixed(2)}吨，待审${preOccupied.toFixed(2)}吨），申请${tonsNum.toFixed(2)}吨`,
    };
  }

  return { valid: true };
}

async function lockStation(stationId, transaction) {
  return await Station.findByPk(stationId, {
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });
}

async function reservePreOccupied(stationId, tons, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) {
    return { valid: false, reason: `站点${stationId}不存在` };
  }
  if (station.status !== "active") {
    return { valid: false, reason: `站点${station.name}未启用` };
  }

  const validation = validateCapacity(station, tons, { checkPreOccupied: true });
  if (!validation.valid) return validation;

  station.preOccupied = parseNum(station.preOccupied) + parseNum(tons);
  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

async function releasePreOccupied(stationId, tons, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) return { valid: true };

  const tonsNum = parseNum(tons);
  station.preOccupied = Math.max(0, parseNum(station.preOccupied) - tonsNum);
  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

async function adjustPreOccupied(stationId, oldTons, newTons, transaction) {
  const oldNum = parseNum(oldTons);
  const newNum = parseNum(newTons);
  const diff = newNum - oldNum;

  if (diff === 0) {
    return { valid: true };
  }

  if (diff > 0) {
    return await reservePreOccupied(stationId, diff, transaction);
  } else {
    return await releasePreOccupied(stationId, -diff, transaction);
  }
}

async function transferPreToOccupied(stationId, tons, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) {
    return { valid: false, reason: `站点${stationId}不存在` };
  }

  const tonsNum = parseNum(tons);
  const validation = validateCapacity(station, tonsNum, { checkPreOccupied: false });
  if (!validation.valid) return validation;

  station.preOccupied = Math.max(0, parseNum(station.preOccupied) - tonsNum);
  station.occupied = parseNum(station.occupied) + tonsNum;
  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

async function occupy(stationId, tons, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) {
    return { valid: false, reason: `站点${stationId}不存在` };
  }

  const tonsNum = parseNum(tons);
  const validation = validateCapacity(station, tonsNum, { checkPreOccupied: false });
  if (!validation.valid) return validation;

  station.occupied = parseNum(station.occupied) + tonsNum;
  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

async function releaseOccupied(stationId, tons, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) return { valid: true };

  const tonsNum = parseNum(tons);
  station.occupied = Math.max(0, parseNum(station.occupied) - tonsNum);
  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

async function adjustOccupiedForCompletion(stationId, plannedTons, actualTons, transaction) {
  const diff = parseNum(plannedTons) - parseNum(actualTons);
  if (diff > 0) {
    return await releaseOccupied(stationId, diff, transaction);
  }
  return { valid: true };
}

async function batchReservePreOccupied(stationTonsList, transaction) {
  const results = [];
  for (const item of stationTonsList) {
    const result = await reservePreOccupied(item.stationId, item.tons, transaction);
    results.push({ ...item, result });
    if (!result.valid) return { valid: false, results };
  }
  return { valid: true, results };
}

async function batchReleasePreOccupied(stationTonsList, transaction) {
  for (const item of stationTonsList) {
    await releasePreOccupied(item.stationId, item.tons, transaction);
  }
  return { valid: true };
}

async function batchTransferPreToOccupied(stationTonsList, transaction) {
  for (const item of stationTonsList) {
    const result = await transferPreToOccupied(item.stationId, item.tons, transaction);
    if (!result.valid) return result;
  }
  return { valid: true };
}

async function getStationLedger(stationId, transaction) {
  const station = await Station.findByPk(stationId, { transaction });
  if (!station) return null;
  return {
    id: station.id,
    name: station.name,
    county: station.county,
    district: station.district,
    dailyCapacity: parseNum(station.dailyCapacity),
    occupied: parseNum(station.occupied),
    preOccupied: parseNum(station.preOccupied),
    available: computeAvailable(station),
    status: station.status,
  };
}

async function getActiveStationsWithAvailable(minAvailable = 0, transaction) {
  return await Station.findAll({
    where: {
      status: "active",
      available: { [Op.gt]: parseNum(minAvailable) },
    },
    order: [["available", "DESC"]],
    transaction,
  });
}

async function getDistrictCapacitySummary(district, transaction) {
  const stations = await Station.findAll({
    where: { district, status: "active" },
    transaction,
  });
  let totalCapacity = 0;
  let totalOccupied = 0;
  let totalPreOccupied = 0;
  let totalAvailable = 0;
  for (const s of stations) {
    totalCapacity += parseNum(s.dailyCapacity);
    totalOccupied += parseNum(s.occupied);
    totalPreOccupied += parseNum(s.preOccupied);
    totalAvailable += computeAvailable(s);
  }
  return {
    district,
    stationCount: stations.length,
    totalCapacity: parseNum(totalCapacity.toFixed(2)),
    totalOccupied: parseNum(totalOccupied.toFixed(2)),
    totalPreOccupied: parseNum(totalPreOccupied.toFixed(2)),
    totalAvailable: parseNum(totalAvailable.toFixed(2)),
    totalGap: parseNum(Math.max(0, totalOccupied + totalPreOccupied - totalCapacity).toFixed(2)),
    utilizationRate: totalCapacity > 0
      ? parseNum((((totalOccupied + totalPreOccupied) / totalCapacity) * 100).toFixed(2))
      : 0,
  };
}

async function getCountyCapacitySummary(county, transaction) {
  const stations = await Station.findAll({
    where: { county, status: "active" },
    transaction,
  });
  let totalCapacity = 0;
  let totalOccupied = 0;
  let totalPreOccupied = 0;
  let totalAvailable = 0;
  for (const s of stations) {
    totalCapacity += parseNum(s.dailyCapacity);
    totalOccupied += parseNum(s.occupied);
    totalPreOccupied += parseNum(s.preOccupied);
    totalAvailable += computeAvailable(s);
  }
  return {
    county,
    stationCount: stations.length,
    totalCapacity: parseNum(totalCapacity.toFixed(2)),
    totalOccupied: parseNum(totalOccupied.toFixed(2)),
    totalPreOccupied: parseNum(totalPreOccupied.toFixed(2)),
    totalAvailable: parseNum(totalAvailable.toFixed(2)),
    totalGap: parseNum(Math.max(0, totalOccupied + totalPreOccupied - totalCapacity).toFixed(2)),
  };
}

async function getOverallCapacitySummary(transaction) {
  const stations = await Station.findAll({
    where: { status: "active" },
    transaction,
  });
  let totalCapacity = 0;
  let totalOccupied = 0;
  let totalPreOccupied = 0;
  let totalAvailable = 0;
  for (const s of stations) {
    totalCapacity += parseNum(s.dailyCapacity);
    totalOccupied += parseNum(s.occupied);
    totalPreOccupied += parseNum(s.preOccupied);
    totalAvailable += computeAvailable(s);
  }
  return {
    stationCount: stations.length,
    totalCapacity: parseNum(totalCapacity.toFixed(2)),
    totalOccupied: parseNum(totalOccupied.toFixed(2)),
    totalPreOccupied: parseNum(totalPreOccupied.toFixed(2)),
    totalAvailable: parseNum(totalAvailable.toFixed(2)),
    totalGap: parseNum(Math.max(0, totalOccupied + totalPreOccupied - totalCapacity).toFixed(2)),
    utilizationRate: totalCapacity > 0
      ? parseNum(((totalOccupied / totalCapacity) * 100).toFixed(2))
      : 0,
  };
}

async function updateStationManual(stationId, fields, transaction) {
  const station = await lockStation(stationId, transaction);
  if (!station) {
    return { valid: false, reason: `站点${stationId}不存在` };
  }

  if (fields.dailyCapacity !== undefined) {
    station.dailyCapacity = parseNum(fields.dailyCapacity);
  }
  if (fields.occupied !== undefined) {
    station.occupied = parseNum(fields.occupied);
  }
  if (fields.preOccupied !== undefined) {
    station.preOccupied = parseNum(fields.preOccupied);
  }
  if (fields.status !== undefined) {
    station.status = fields.status;
  }
  if (fields.name !== undefined) station.name = fields.name;
  if (fields.county !== undefined) station.county = fields.county;
  if (fields.district !== undefined) station.district = fields.district;
  if (fields.location !== undefined) station.location = fields.location;

  station.available = computeAvailable(station);
  await station.save({ transaction });

  return { valid: true, station };
}

module.exports = {
  parseNum,
  getStationNumbers,
  computeAvailable,
  validateCapacity,
  lockStation,
  reservePreOccupied,
  releasePreOccupied,
  adjustPreOccupied,
  transferPreToOccupied,
  occupy,
  releaseOccupied,
  adjustOccupiedForCompletion,
  batchReservePreOccupied,
  batchReleasePreOccupied,
  batchTransferPreToOccupied,
  getStationLedger,
  getActiveStationsWithAvailable,
  getDistrictCapacitySummary,
  getCountyCapacitySummary,
  getOverallCapacitySummary,
  updateStationManual,
};
