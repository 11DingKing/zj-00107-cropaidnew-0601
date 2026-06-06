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

const URGENCY_SCORES = { critical: 100, urgent: 50, normal: 10 };

const SCORING_WEIGHTS = {
  sameDistrictBonus: 50,
  crossDistrictPenalty: 30,
  sameCountyBonus: 30,
  availabilityRatioWeight: 20,
  distanceWeight: 40,
  costWeight: 10,
};

function parseNum(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function calculateDistance(fromStation, toStation) {
  if (!fromStation || !toStation) return 100;
  if (fromStation.county === toStation.county) return 15;
  const countyKey = `${fromStation.county}-${toStation.county}`;
  if (COUNTY_DISTANCES[countyKey]) return COUNTY_DISTANCES[countyKey];
  if (fromStation.district === toStation.district) return 50;
  const districtKey = `${fromStation.district}-${toStation.district}`;
  return DISTRICT_DISTANCES[districtKey] || 100;
}

function calculateTransportCost(distance, tons) {
  return parseNum(distance) * parseNum(tons) * TRANSPORT_CONFIG.COST_PER_KM_PER_TON;
}

function calculateCostPerTon(distance) {
  return parseNum(distance) * TRANSPORT_CONFIG.COST_PER_KM_PER_TON;
}

function calculateEstimatedArrivalHours(distance) {
  const travelHours = (parseNum(distance) * 2) / TRANSPORT_CONFIG.TRUCK_SPEED;
  return travelHours + TRANSPORT_CONFIG.LOADING_UNLOADING_HOURS;
}

function calculateEstimatedCapacity(distance) {
  const roundTripsPerDay = Math.max(
    1,
    Math.floor(8 / ((parseNum(distance) * 2) / TRANSPORT_CONFIG.TRUCK_SPEED + 2)),
  );
  return roundTripsPerDay * TRANSPORT_CONFIG.TRUCK_CAPACITY;
}

function getUrgencyScore(demand) {
  if (!demand) return 0;
  const baseScore = URGENCY_SCORES[demand.urgencyLevel] || 0;
  const daysBonus = Math.max(0, 10 - parseNum(demand.urgentDays)) * 2;
  return baseScore + daysBonus;
}

function sortDemandsByUrgency(demands) {
  return [...demands]
    .map((demand) => ({ demand, urgencyScore: getUrgencyScore(demand) }))
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
    .map((item) => item.demand);
}

function scoreStation(station, fromStation, demand) {
  const distance = calculateDistance(fromStation, station);
  const available = parseNum(station.available);
  const dailyCapacity = parseNum(station.dailyCapacity);
  const costPerTon = calculateCostPerTon(distance);

  let score = 0;

  if (station.district === demand.district) score += SCORING_WEIGHTS.sameDistrictBonus;
  else if (station.district !== fromStation.district) score -= SCORING_WEIGHTS.crossDistrictPenalty;

  if (station.county === demand.county) score += SCORING_WEIGHTS.sameCountyBonus;

  if (dailyCapacity > 0) {
    score += (available / dailyCapacity) * SCORING_WEIGHTS.availabilityRatioWeight;
  }

  score -= (distance / 100) * SCORING_WEIGHTS.distanceWeight;

  score -= (costPerTon / 100) * SCORING_WEIGHTS.costWeight;

  return {
    score,
    distance,
    costPerTon,
    available,
    dailyCapacity,
    isSameDistrict: station.district === demand.district,
    isSameCounty: station.county === demand.county,
    isCrossDistrict: fromStation.district !== station.district,
  };
}

function rankStations(stations, fromStation, demand) {
  return stations
    .map((station) => ({ station, ...scoreStation(station, fromStation, demand) }))
    .sort((a, b) => b.score - a.score);
}

function buildDispatchItem(fromStation, toStation, tons, demand, options = {}) {
  const { splitGroupId = null, planId = null } = options;
  const distance = calculateDistance(fromStation, toStation);
  const isCrossDistrict = fromStation.district !== toStation.district;
  const transportCost = calculateTransportCost(distance, tons);
  const costPerTon = parseNum((transportCost / parseNum(tons)).toFixed(2));
  const estimatedCapacity = calculateEstimatedCapacity(distance);
  const estimatedArrivalHours = calculateEstimatedArrivalHours(distance);
  const isLongDistance = distance >= TRANSPORT_CONFIG.LONG_DISTANCE_THRESHOLD;

  const dispatchDate = new Date();
  dispatchDate.setDate(dispatchDate.getDate() + parseNum(demand.urgentDays));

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
    tons: parseNum(parseNum(tons).toFixed(2)),
    deadline: dispatchDate,
    isCrossDistrict,
    distance,
    transportCost: parseNum(transportCost.toFixed(2)),
    costPerTon,
    estimatedCapacity: parseNum(estimatedCapacity.toFixed(2)),
    estimatedArrivalHours: parseNum(estimatedArrivalHours.toFixed(1)),
    isLongDistance,
    isSplitDispatch: !!splitGroupId,
    splitGroupId: splitGroupId || null,
    planId: planId || null,
    status: "created",
    remark,
  };
}

function matchDemandToStations(demand, fromStation, availableStations) {
  let remainingTons = parseNum(demand.remainingTons);
  const dispatchItems = [];
  const totalDemandTons = remainingTons;

  const ranked = rankStations(availableStations, fromStation, demand);
  const splitGroupId = `SPLIT${Date.now().toString().slice(-8)}`;
  const needSplit = remainingTons >= TRANSPORT_CONFIG.SPLIT_THRESHOLD;

  const stagedAvailability = new Map();
  availableStations.forEach((s) => stagedAvailability.set(s.id, parseNum(s.available)));

  for (const { station, distance, costPerTon, dailyCapacity } of ranked) {
    if (remainingTons <= 0) break;

    const stationAvailable = stagedAvailability.get(station.id) || 0;
    if (stationAvailable <= 0) continue;

    let assignTons = Math.min(
      remainingTons,
      stationAvailable,
      dailyCapacity,
    );

    if (assignTons <= 0) continue;

    const currentSplitGroupId = needSplit ? splitGroupId : null;
    const dispatchItem = buildDispatchItem(fromStation, station, assignTons, demand, {
      splitGroupId: currentSplitGroupId,
      planId: null,
    });
    dispatchItem.costPerTon = parseNum(costPerTon.toFixed(2));
    dispatchItems.push(dispatchItem);

    stagedAvailability.set(station.id, stationAvailable - assignTons);
    remainingTons -= assignTons;
  }

  const totalCost = dispatchItems.reduce(
    (sum, item) => sum + parseNum(item.transportCost),
    0,
  );
  const totalDistance = dispatchItems.reduce(
    (sum, item) => sum + parseNum(item.distance),
    0,
  );
  const stationIds = [...new Set(dispatchItems.map((item) => item.toStationId))];
  const hasLongDistance = dispatchItems.some((item) => item.isLongDistance);
  const hasSplitDispatch = dispatchItems.some((item) => item.isSplitDispatch);
  const allocatedTons = totalDemandTons - remainingTons;

  const planType = demand.isExternal ? "external" : "normal";

  let summary = `【${planType === "external" ? "省外代烘" : "常规调度"}方案】`;
  summary += `需求${parseNum(demand.totalTons).toFixed(2)}吨，拟分配${allocatedTons.toFixed(2)}吨，`;
  summary += `涉及${stationIds.length}个站点，`;
  summary += `预估总成本${totalCost.toFixed(2)}元，`;
  summary += `总运距${totalDistance.toFixed(2)}公里，`;
  if (hasLongDistance) summary += "含长途调运，";
  if (hasSplitDispatch) summary += "含拆分调度，";
  if (remainingTons > 0) summary += `剩余${remainingTons.toFixed(2)}吨暂无法分配`;

  return {
    demand,
    planType,
    totalTons: parseNum(allocatedTons.toFixed(2)),
    remainingTons: parseNum(remainingTons.toFixed(2)),
    totalCost: parseNum(totalCost.toFixed(2)),
    totalDistance: parseNum(totalDistance.toFixed(2)),
    stationCount: stationIds.length,
    hasLongDistance,
    hasSplitDispatch,
    summary,
    dispatchItems,
  };
}

module.exports = {
  DISTRICT_DISTANCES,
  COUNTY_DISTANCES,
  TRANSPORT_CONFIG,
  URGENCY_SCORES,
  SCORING_WEIGHTS,
  parseNum,
  calculateDistance,
  calculateTransportCost,
  calculateCostPerTon,
  calculateEstimatedArrivalHours,
  calculateEstimatedCapacity,
  getUrgencyScore,
  sortDemandsByUrgency,
  scoreStation,
  rankStations,
  buildDispatchItem,
  matchDemandToStations,
};
