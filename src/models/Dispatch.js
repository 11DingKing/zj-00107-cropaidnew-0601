const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Dispatch = sequelize.define(
  "Dispatch",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    dispatchNo: {
      type: DataTypes.STRING(30),
      unique: true,
      comment: "调度单号",
    },
    demandId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: "关联需求ID",
    },
    fromStationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: "调出方站点ID",
    },
    fromStationName: {
      type: DataTypes.STRING(100),
      comment: "调出方站点名称（冗余）",
    },
    fromCounty: {
      type: DataTypes.STRING(50),
      comment: "调出方所属县（冗余）",
    },
    fromDistrict: {
      type: DataTypes.STRING(50),
      comment: "调出方所属片区（冗余）",
    },
    toStationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: "承接方站点ID",
    },
    toStationName: {
      type: DataTypes.STRING(100),
      comment: "承接方站点名称（冗余）",
    },
    toCounty: {
      type: DataTypes.STRING(50),
      comment: "承接方所属县（冗余）",
    },
    toDistrict: {
      type: DataTypes.STRING(50),
      comment: "承接方所属片区（冗余）",
    },
    tons: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      comment: "调运吨数",
    },
    deadline: {
      type: DataTypes.DATE,
      allowNull: false,
      comment: "完成时限",
    },
    isCrossDistrict: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否跨片区",
    },
    distance: {
      type: DataTypes.DECIMAL(8, 2),
      comment: "运距（公里）",
    },
    transportCost: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "预估调运成本（元）",
    },
    costPerTon: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "单位吨成本（元/吨）",
    },
    estimatedCapacity: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "预估运力（吨/天）",
    },
    estimatedArrivalHours: {
      type: DataTypes.DECIMAL(6, 1),
      comment: "预估到达时效（小时）",
    },
    isLongDistance: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否长途调运（需标注）",
    },
    isSplitDispatch: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否拆分调度",
    },
    splitGroupId: {
      type: DataTypes.STRING(30),
      comment: "拆分调度组ID",
    },
    planId: {
      type: DataTypes.INTEGER,
      comment: "关联调度方案ID",
    },
    actualTons: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "实际烘干吨数",
    },
    completedAt: {
      type: DataTypes.DATE,
      comment: "完成时间",
    },
    status: {
      type: DataTypes.ENUM(
        "created",
        "accepted",
        "processing",
        "completed",
        "cancelled",
      ),
      defaultValue: "created",
      comment: "状态：已创建/已承接/烘干中/已完成/已取消",
    },
    remark: {
      type: DataTypes.TEXT,
      comment: "备注",
    },
  },
  {
    tableName: "dispatches",
  },
);

module.exports = Dispatch;
