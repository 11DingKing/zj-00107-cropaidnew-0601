const sequelize = require("../config/database");
const { Station, Demand, Dispatch, DispatchPlan } = require("../models");

const stationsData = [
  {
    name: "清河县第一烘干中心",
    county: "清河县",
    district: "北",
    dailyCapacity: 500,
    occupied: 320,
    location: "清河县经济开发区",
  },
  {
    name: "清河县第二烘干站",
    county: "清河县",
    district: "北",
    dailyCapacity: 300,
    occupied: 300,
    location: "清河县油坊镇",
  },
  {
    name: "临西县中心烘干厂",
    county: "临西县",
    district: "北",
    dailyCapacity: 450,
    occupied: 180,
    location: "临西县临西镇",
  },
  {
    name: "临西县河西镇烘干站",
    county: "临西县",
    district: "北",
    dailyCapacity: 280,
    occupied: 100,
    location: "临西县河西镇",
  },
  {
    name: "南宫市粮食烘干中心",
    county: "南宫市",
    district: "南",
    dailyCapacity: 600,
    occupied: 250,
    location: "南宫市工业聚集区",
  },
  {
    name: "南宫市垂杨镇烘干站",
    county: "南宫市",
    district: "南",
    dailyCapacity: 350,
    occupied: 350,
    location: "南宫市垂杨镇",
  },
  {
    name: "威县第一烘干基地",
    county: "威县",
    district: "南",
    dailyCapacity: 550,
    occupied: 200,
    location: "威县洺州镇",
  },
  {
    name: "威县章台镇烘干站",
    county: "威县",
    district: "南",
    dailyCapacity: 320,
    occupied: 150,
    location: "威县章台镇",
  },
  {
    name: "故城县粮食烘干中心",
    county: "故城县",
    district: "东",
    dailyCapacity: 480,
    occupied: 480,
    location: "故城县郑口镇",
  },
  {
    name: "故城县建国镇烘干站",
    county: "故城县",
    district: "东",
    dailyCapacity: 260,
    occupied: 200,
    location: "故城县建国镇",
  },
  {
    name: "景县中心烘干厂",
    county: "景县",
    district: "东",
    dailyCapacity: 520,
    occupied: 180,
    location: "景县景州镇",
  },
  {
    name: "景县龙华镇烘干站",
    county: "景县",
    district: "东",
    dailyCapacity: 300,
    occupied: 120,
    location: "景县龙华镇",
  },
  {
    name: "内丘县烘干中心",
    county: "内丘县",
    district: "西",
    dailyCapacity: 420,
    occupied: 300,
    location: "内丘县内丘镇",
  },
  {
    name: "内丘县金店镇烘干站",
    county: "内丘县",
    district: "西",
    dailyCapacity: 250,
    occupied: 80,
    location: "内丘县金店镇",
  },
  {
    name: "临城县粮食烘干基地",
    county: "临城县",
    district: "西",
    dailyCapacity: 380,
    occupied: 150,
    location: "临城县临城镇",
  },
  {
    name: "临城县东镇镇烘干站",
    county: "临城县",
    district: "西",
    dailyCapacity: 220,
    occupied: 220,
    location: "临城县东镇镇",
  },
];

const demandsData = [
  {
    county: "清河县",
    district: "北",
    grainType: "小麦",
    totalTons: 800,
    urgentDays: 1,
    description: "连日阴雨，小麦湿度大，急需烘干",
    isExternal: false,
  },
  {
    county: "故城县",
    district: "东",
    grainType: "小麦",
    totalTons: 650,
    urgentDays: 2,
    description: "夏收高峰期，本地烘干能力不足",
    isExternal: false,
  },
  {
    county: "南宫市",
    district: "南",
    grainType: "小麦",
    totalTons: 400,
    urgentDays: 3,
    description: "部分小麦已开始发热，需尽快烘干",
    isExternal: false,
  },
  {
    county: "内丘县",
    district: "西",
    grainType: "小麦",
    totalTons: 350,
    urgentDays: 5,
    description: "小麦陆续收获，需要错峰烘干",
    isExternal: false,
  },
  {
    county: "临西县",
    district: "北",
    grainType: "小麦",
    totalTons: 200,
    urgentDays: 4,
    description: "丰收季节省际互助代烘",
    isExternal: true,
    externalProvince: "山东省",
    externalOrg: "山东省德州市农业农村局",
  },
  {
    county: "清河县",
    district: "北",
    grainType: "小麦",
    totalTons: 150,
    urgentDays: 3,
    description: "邻省应急代烘",
    isExternal: true,
    externalProvince: "河南省",
    externalOrg: "河南省濮阳市粮食局",
  },
];

const initData = async () => {
  try {
    await sequelize.sync({ force: true });
    console.log("数据库表创建成功");

    const stationsWithAvailable = stationsData.map((s) => ({
      ...s,
      preOccupied: 0,
      available: s.dailyCapacity - s.occupied,
    }));
    const stations = await Station.bulkCreate(stationsWithAvailable);
    console.log(`成功创建 ${stations.length} 个烘干站点`);

    const demandsWithFields = demandsData.map((d) => ({
      ...d,
      remainingTons: d.totalTons,
      urgencyLevel:
        d.urgentDays <= 1
          ? "critical"
          : d.urgentDays <= 3
            ? "urgent"
            : "normal",
    }));
    const demands = await Demand.bulkCreate(demandsWithFields);
    console.log(`成功创建 ${demands.length} 条待烘需求`);

    const dispatchDate = new Date();
    dispatchDate.setDate(dispatchDate.getDate() + 2);

    const existingDispatch = await Dispatch.create({
      dispatchNo: "DISP20260604001",
      demandId: demands[1].id,
      fromStationId: stations[8].id,
      fromStationName: stations[8].name,
      fromCounty: stations[8].county,
      fromDistrict: stations[8].district,
      toStationId: stations[10].id,
      toStationName: stations[10].name,
      toCounty: stations[10].county,
      toDistrict: stations[10].district,
      tons: 200,
      deadline: dispatchDate,
      isCrossDistrict: false,
      distance: 35,
      status: "accepted",
      remark: "故城县-景县跨县调度，同属东部片区",
    });

    const toStation = stations[10];
    toStation.occupied = parseFloat(toStation.occupied) + 200;
    toStation.available =
      parseFloat(toStation.dailyCapacity) - parseFloat(toStation.occupied);
    await toStation.save();

    const demand = demands[1];
    demand.remainingTons = parseFloat(demand.totalTons) - 200;
    demand.status = "partial";
    await demand.save();

    console.log(`成功创建1条已撮合跨区调度单：${existingDispatch.dispatchNo}`);
    console.log("数据初始化完成！");

    console.log("\n=== 站点概览 ===");
    for (const s of stations) {
      console.log(
        `${s.district}片区 | ${s.county} | ${s.name} | 能力:${s.dailyCapacity}吨/日 | 已用:${s.occupied}吨 | 待审:${s.preOccupied}吨 | 余量:${s.available}吨`,
      );
    }

    console.log("\n=== 需求概览 ===");
    for (const d of demands) {
      console.log(
        `${d.county} | ${d.grainType} | 总量:${d.totalTons}吨 | 剩余:${d.remainingTons}吨 | ${d.urgentDays}天内 | ${d.urgencyLevel}`,
      );
    }

    process.exit(0);
  } catch (error) {
    console.error("数据初始化失败:", error);
    process.exit(1);
  }
};

initData();
