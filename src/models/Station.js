const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Station = sequelize.define(
  "Station",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      comment: "站点名称",
    },
    county: {
      type: DataTypes.STRING(50),
      allowNull: false,
      comment: "所属县",
    },
    district: {
      type: DataTypes.STRING(50),
      allowNull: false,
      comment: "所属片区（南/北/东/西）",
    },
    dailyCapacity: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      comment: "日烘干能力（吨）",
    },
    occupied: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      comment: "当前已占用（吨）",
    },
    preOccupied: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      comment: "待审定预占用（吨）",
    },
    available: {
      type: DataTypes.DECIMAL(10, 2),
      comment: "闲置余量（吨）",
    },
    location: {
      type: DataTypes.STRING(200),
      comment: "地理位置描述",
    },
    status: {
      type: DataTypes.ENUM("active", "inactive"),
      defaultValue: "active",
      comment: "状态",
    },
  },
  {
    tableName: "stations",
    hooks: {
      beforeCreate: (station) => {
        station.available =
          station.dailyCapacity - station.occupied - station.preOccupied;
      },
      beforeUpdate: (station) => {
        station.available =
          station.dailyCapacity - station.occupied - station.preOccupied;
      },
    },
  },
);

module.exports = Station;
