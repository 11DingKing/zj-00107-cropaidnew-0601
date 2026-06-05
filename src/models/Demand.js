const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Demand = sequelize.define(
  "Demand",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    county: {
      type: DataTypes.STRING(50),
      allowNull: false,
      comment: "报送县",
    },
    district: {
      type: DataTypes.STRING(50),
      comment: "所属片区（南/北/东/西）",
    },
    grainType: {
      type: DataTypes.STRING(30),
      allowNull: false,
      comment: "粮种（小麦/水稻/玉米等）",
    },
    totalTons: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      comment: "总吨数",
    },
    remainingTons: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "剩余待分配吨数",
    },
    urgentDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      comment: "紧急窗口（几天内必须烘完）",
    },
    urgencyLevel: {
      type: DataTypes.ENUM("critical", "urgent", "normal"),
      comment: "紧急程度（系统自动计算）",
    },
    status: {
      type: DataTypes.ENUM("pending", "partial", "completed"),
      defaultValue: "pending",
      comment: "状态：待分配/部分分配/已完成",
    },
    description: {
      type: DataTypes.TEXT,
      comment: "备注说明",
    },
    isExternal: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: "是否省外代烘需求",
    },
    externalProvince: {
      type: DataTypes.STRING(50),
      comment: "省外来源省份",
    },
    externalOrg: {
      type: DataTypes.STRING(100),
      comment: "省外委托单位",
    },
  },
  {
    tableName: "demands",
    hooks: {
      beforeCreate: (demand) => {
        demand.remainingTons = demand.totalTons;
        if (demand.urgentDays <= 1) {
          demand.urgencyLevel = "critical";
        } else if (demand.urgentDays <= 3) {
          demand.urgencyLevel = "urgent";
        } else {
          demand.urgencyLevel = "normal";
        }
      },
    },
  },
);

module.exports = Demand;
