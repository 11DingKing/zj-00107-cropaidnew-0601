const sequelize = require("../config/database");
const { Station, Demand, Dispatch, DispatchPlan } = require("../models");
const dispatchService = require("../services/dispatchService");

async function testPreOccupiedFlow() {
  try {
    await sequelize.sync({ force: true });
    console.log("=== 数据库重置完成 ===\n");

    const testStation = await Station.create({
      name: "测试烘干站",
      county: "清河县",
      district: "北",
      dailyCapacity: 500,
      occupied: 100,
      preOccupied: 0,
      status: "active",
    });

    const fromStation = await Station.create({
      name: "调出站点",
      county: "清河县",
      district: "北",
      dailyCapacity: 300,
      occupied: 280,
      preOccupied: 0,
      status: "active",
    });

    const demand = await Demand.create({
      county: "清河县",
      district: "北",
      grainType: "小麦",
      totalTons: 300,
      urgentDays: 2,
      description: "测试需求",
      isExternal: false,
    });

    console.log("=== 初始状态 ===");
    console.log(
      `测试站点: 能力=${testStation.dailyCapacity}, 已用=${testStation.occupied}, 待审=${testStation.preOccupied}, 可用=${testStation.available}`,
    );
    console.log(`需求: 总量=${demand.totalTons}, 剩余=${demand.remainingTons}\n`);

    console.log("=== 测试1: 创建方案，验证预占用 ===");
    const createResult = await dispatchService.createDispatchPlan(
      demand.id,
      "测试员",
    );
    console.log(`创建结果: ${createResult.message}`);
    const plan = createResult.data;

    const stationAfterCreate = await Station.findByPk(testStation.id);
    console.log(
      `创建方案后: 能力=${stationAfterCreate.dailyCapacity}, 已用=${stationAfterCreate.occupied}, 待审=${stationAfterCreate.preOccupied}, 可用=${stationAfterCreate.available}`,
    );

    const preOccupiedTons = plan.dispatches.reduce(
      (sum, d) => sum + parseFloat(d.tons),
      0,
    );
    console.log(`方案总吨数: ${preOccupiedTons} 吨`);
    console.log(
      `预占用验证: ${stationAfterCreate.preOccupied === preOccupiedTons ? "✓ 通过" : "✗ 失败"} (期望: ${preOccupiedTons}, 实际: ${stationAfterCreate.preOccupied})\n`,
    );

    console.log("=== 测试2: 再创建一个同需求的方案，验证预扣阻止重复派单 ===");
    const createResult2 = await dispatchService.createDispatchPlan(
      demand.id,
      "测试员",
    );
    console.log(`创建结果: ${createResult2.message}`);
    console.log(
      `重复派单验证: ${createResult2.code !== 200 ? "✓ 通过 - 正确阻止了重复派单" : "✗ 失败 - 应该阻止重复派单"}\n`,
    );

    console.log("=== 测试3: 审核驳回，验证预占用释放 ===");
    const rejectResult = await dispatchService.reviewDispatchPlan(
      plan.id,
      "reject",
      "测试驳回",
      "测试员",
    );
    console.log(`驳回结果: ${rejectResult.message}`);

    const stationAfterReject = await Station.findByPk(testStation.id);
    console.log(
      `驳回后: 能力=${stationAfterReject.dailyCapacity}, 已用=${stationAfterReject.occupied}, 待审=${stationAfterReject.preOccupied}, 可用=${stationAfterReject.available}`,
    );
    console.log(
      `释放验证: ${stationAfterReject.preOccupied === 0 ? "✓ 通过" : "✗ 失败"} (期望: 0, 实际: ${stationAfterReject.preOccupied})\n`,
    );

    console.log("=== 测试4: 重新创建方案并审核通过 ===");
    const createResult3 = await dispatchService.createDispatchPlan(
      demand.id,
      "测试员",
    );
    console.log(`创建结果: ${createResult3.message}`);
    const plan3 = createResult3.data;

    const approveResult = await dispatchService.reviewDispatchPlan(
      plan3.id,
      "approve",
      "测试通过",
      "测试员",
    );
    console.log(`审核结果: ${approveResult.message}\n`);

    console.log("=== 测试5: 修改方案 - 更换承接方 ===");
    const newStation = await Station.create({
      name: "新承接站点",
      county: "临西县",
      district: "北",
      dailyCapacity: 400,
      occupied: 50,
      preOccupied: 0,
      status: "active",
    });

    const oldDispatch = plan3.dispatches[0];
    const oldTons = parseFloat(oldDispatch.tons);
    const oldToStationId = oldDispatch.toStationId;

    const updateResult = await dispatchService.updateDispatchPlanItems(
      plan3.id,
      [
        {
          id: oldDispatch.id,
          toStationId: newStation.id,
          tons: 250,
        },
      ],
      "测试员",
    );
    console.log(`修改结果: ${updateResult.message}`);

    const oldStationAfterUpdate = await Station.findByPk(oldToStationId);
    const newStationAfterUpdate = await Station.findByPk(newStation.id);

    console.log(
      `原承接站: 已用=${oldStationAfterUpdate.occupied}, 待审=${oldStationAfterUpdate.preOccupied}, 可用=${oldStationAfterUpdate.available}`,
    );
    console.log(
      `新承接站: 已用=${newStationAfterUpdate.occupied}, 待审=${newStationAfterUpdate.preOccupied}, 可用=${newStationAfterUpdate.available}`,
    );
    console.log(
      `原站释放验证: ${oldStationAfterUpdate.preOccupied === 0 ? "✓ 通过" : "✗ 失败"} (期望: 0, 实际: ${oldStationAfterUpdate.preOccupied})`,
    );
    console.log(
      `新站预占验证: ${newStationAfterUpdate.preOccupied === 250 ? "✓ 通过" : "✗ 失败"} (期望: 250, 实际: ${newStationAfterUpdate.preOccupied})\n`,
    );

    console.log("=== 测试6: 重新审核后下发方案，验证预占用转正式占用 ===");
    const reApproveResult = await dispatchService.reviewDispatchPlan(
      plan3.id,
      "approve",
      "修改后重新审核通过",
      "测试员",
    );
    console.log(`重新审核结果: ${reApproveResult.message}`);

    const issueResult = await dispatchService.issueDispatchPlan(
      plan3.id,
      "测试员",
    );
    console.log(`下发结果: ${issueResult.message}`);

    const newStationAfterIssue = await Station.findByPk(newStation.id);
    console.log(
      `下发后新站: 已用=${newStationAfterIssue.occupied}, 待审=${newStationAfterIssue.preOccupied}, 可用=${newStationAfterIssue.available}`,
    );
    console.log(
      `正式占用验证: ${newStationAfterIssue.occupied === 50 + 250 ? "✓ 通过" : "✗ 失败"} (期望: 300, 实际: ${newStationAfterIssue.occupied})`,
    );
    console.log(
      `预占清零验证: ${newStationAfterIssue.preOccupied === 0 ? "✓ 通过" : "✗ 失败"} (期望: 0, 实际: ${newStationAfterIssue.preOccupied})\n`,
    );

    console.log("=== 测试7: 取消方案 - 验证时效清除 ===");
    await Station.create({
      name: "南宫市调出站点",
      county: "南宫市",
      district: "南",
      dailyCapacity: 200,
      occupied: 0,
      preOccupied: 0,
      status: "active",
    });

    await Station.create({
      name: "南宫市承接站点",
      county: "南宫市",
      district: "南",
      dailyCapacity: 300,
      occupied: 50,
      preOccupied: 0,
      status: "active",
    });

    const demand2 = await Demand.create({
      county: "南宫市",
      district: "南",
      grainType: "小麦",
      totalTons: 100,
      urgentDays: 3,
      description: "测试时效清除",
      isExternal: true,
      externalProvince: "山东省",
    });

    const createResult4 = await dispatchService.createDispatchPlan(
      demand2.id,
      "测试员",
    );
    console.log(`创建方案4结果: ${createResult4.message}`);
    
    if (createResult4.code !== 200 || !createResult4.data) {
      console.error("创建方案4失败:", createResult4);
      throw new Error("创建方案4失败");
    }
    
    const plan4 = createResult4.data;

    console.log(
      `取消前时效: distance=${plan4.dispatches[0].distance}, hours=${plan4.dispatches[0].estimatedArrivalHours}`,
    );

    const cancelResult = await dispatchService.cancelDispatchPlan(
      plan4.id,
      "测试员",
    );
    console.log(`取消结果: ${cancelResult.message}`);

    const dispatchAfterCancel = await Dispatch.findByPk(
      plan4.dispatches[0].id,
    );
    console.log(
      `取消后时效: distance=${dispatchAfterCancel.distance}, hours=${dispatchAfterCancel.estimatedArrivalHours}, status=${dispatchAfterCancel.status}`,
    );
    console.log(
      `时效清除验证: ${dispatchAfterCancel.distance === 0 && dispatchAfterCancel.estimatedArrivalHours === 0 ? "✓ 通过" : "✗ 失败"}`,
    );
    console.log(
      `状态验证: ${dispatchAfterCancel.status === "cancelled" ? "✓ 通过" : "✗ 失败"}\n`,
    );

    console.log("=== 测试8: 站点可用量计算验证 ===");
    const finalStation = await Station.create({
      name: "最终验证站",
      county: "威县",
      district: "南",
      dailyCapacity: 500,
      occupied: 100,
      preOccupied: 150,
      status: "active",
    });

    const expectedAvailable = 500 - 100 - 150;
    console.log(
      `站点: 能力=${finalStation.dailyCapacity}, 已用=${finalStation.occupied}, 待审=${finalStation.preOccupied}`,
    );
    console.log(
      `可用量计算: 期望=${expectedAvailable}, 实际=${finalStation.available}`,
    );
    console.log(
      `可用量验证: ${finalStation.available === expectedAvailable ? "✓ 通过" : "✗ 失败"}\n`,
    );

    console.log("=== 所有测试完成 ===");
    process.exit(0);
  } catch (error) {
    console.error("测试失败:", error);
    process.exit(1);
  }
}

testPreOccupiedFlow();
