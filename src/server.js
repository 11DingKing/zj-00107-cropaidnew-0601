const express = require("express");
const cors = require("cors");
const sequelize = require("./config/database");

const stationsRouter = require("./routes/stations");
const demandsRouter = require("./routes/demands");
const dispatchesRouter = require("./routes/dispatches");
const dispatchPlansRouter = require("./routes/dispatchPlans");
const statisticsRouter = require("./routes/statistics");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  next();
});

app.get("/api/health", (req, res) => {
  res.json({
    code: 200,
    message: "跨区域粮食烘干能力互济调度系统运行正常",
    timestamp: new Date().toISOString(),
    version: "2.0.0",
    features: {
      costOptimization: "跨片区调运成本与运距权衡",
      planReview: "调度方案预演与审定工作流",
      externalLedger: "省外代烘单独台账",
      splitDispatch: "长途调运标注与拆分调度",
    },
  });
});

app.use("/api/stations", stationsRouter);
app.use("/api/demands", demandsRouter);
app.use("/api/dispatches", dispatchesRouter);
app.use("/api/dispatch-plans", dispatchPlansRouter);
app.use("/api/statistics", statisticsRouter);

app.get("/api", (req, res) => {
  res.json({
    code: 200,
    message: "欢迎使用跨区域粮食烘干能力互济调度系统API",
    endpoints: {
      stations: "/api/stations - 烘干站点管理",
      demands: "/api/demands - 待烘需求管理（支持省外代烘标识）",
      dispatches: "/api/dispatches - 调度单管理（含成本时效）",
      dispatchPlans: "/api/dispatch-plans - 调度方案预演与审定",
      statistics: "/api/statistics - 统计查询（含省外台账、成本分析）",
      health: "/api/health - 健康检查",
    },
    version: "2.0.0",
    features: [
      "跨片区调运成本与运距权衡",
      "调度方案预演与审定工作流",
      "省外代烘单独台账",
      "长途调运标注与拆分调度",
    ],
  });
});

app.use((err, req, res, next) => {
  console.error("服务器错误:", err);
  res.status(500).json({
    code: 500,
    message: "服务器内部错误",
    error: err.message,
  });
});

app.use((req, res) => {
  res.status(404).json({
    code: 404,
    message: "接口不存在",
  });
});

const startServer = async () => {
  try {
    await sequelize.authenticate();
    console.log("数据库连接成功");

    app.listen(PORT, () => {
      console.log(`\n========================================`);
      console.log(`  跨区域粮食烘干能力互济调度系统`);
      console.log(`  服务器已启动: http://localhost:${PORT}`);
      console.log(`  API 文档: http://localhost:${PORT}/api`);
      console.log(`========================================\n`);
    });
  } catch (error) {
    console.error("服务器启动失败:", error);
    process.exit(1);
  }
};

startServer();
