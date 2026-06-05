const Station = require("./Station");
const Demand = require("./Demand");
const Dispatch = require("./Dispatch");
const DispatchPlan = require("./DispatchPlan");

Demand.hasMany(Dispatch, { foreignKey: "demandId", as: "dispatches" });
Dispatch.belongsTo(Demand, { foreignKey: "demandId", as: "demand" });

Demand.hasMany(DispatchPlan, { foreignKey: "demandId", as: "plans" });
DispatchPlan.belongsTo(Demand, { foreignKey: "demandId", as: "demand" });

DispatchPlan.hasMany(Dispatch, { foreignKey: "planId", as: "dispatches" });
Dispatch.belongsTo(DispatchPlan, { foreignKey: "planId", as: "plan" });

Station.hasMany(Dispatch, {
  foreignKey: "fromStationId",
  as: "outboundDispatches",
});
Station.hasMany(Dispatch, {
  foreignKey: "toStationId",
  as: "inboundDispatches",
});
Dispatch.belongsTo(Station, { foreignKey: "fromStationId", as: "fromStation" });
Dispatch.belongsTo(Station, { foreignKey: "toStationId", as: "toStation" });

module.exports = {
  Station,
  Demand,
  Dispatch,
  DispatchPlan,
};
