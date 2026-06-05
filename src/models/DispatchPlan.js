const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const DispatchPlan = sequelize.define(
  "DispatchPlan",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    planNo: {
      type: DataTypes.STRING(30),
      unique: true,
      comment: "方案编号",
    },
    demandId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: "关联需求ID",
    },
    planType: {
      type: DataTypes.ENUM("normal", "external"),
      defaultValue: "normal",
      comment: "方案类型：常规/省外代烘",
    },
    status: {
      type: DataTypes.ENUM("draft", "reviewing", "approved", "rejected", "issued", "cancelled"),
      defaultValue: "draft",
      comment: "状态：草稿/审核中/已通过/已驳回/已下发/已取消",
    },
    totalTons: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      comment: "方案总吨数",
    },
    totalCost: {
      type: DataTypes.DECIMAL(12, 2),
      comment: "预估总成本",
    },
    totalDistance: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "总运距",
    },
    stationCount: {
      type: DataTypes.INTEGER,
      comment: "涉及站点数",
    },
    hasLongDistance: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否包含长途调运",
    },
    hasSplitDispatch: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否包含拆分调度",
    },
    summary: {
      type: DataTypes.TEXT,
      comment: "方案摘要说明",
    },
    reviewRemark: {
      type: DataTypes.TEXT,
      comment: "审核意见",
    },
    reviewedBy: {
      type: DataTypes.STRING(50),
      comment: "审核人",
    },
    reviewedAt: {
      type: DataTypes.DATE,
      comment: "审核时间",
    },
    issuedBy: {
      type: DataTypes.STRING(50),
      comment: "下发人",
    },
    issuedAt: {
      type: DataTypes.DATE,
      comment: "下发时间",
    },
    createdBy: {
      type: DataTypes.STRING(50),
      comment: "创建人",
    },
  },
  {
    tableName: "dispatch_plans",
    hooks: {
      beforeCreate: (plan) => {
        plan.planNo = `PLAN${Date.now().toString().slice(-8)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      },
    },
  },
);

module.exports = DispatchPlan;
