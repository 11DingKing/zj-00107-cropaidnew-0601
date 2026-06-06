const express = require("express");
const router = express.Router();
const dispatchService = require("../services/dispatchService");
const statisticsAggregator = require("../services/statisticsAggregator");

router.get("/overview", async (req, res) => {
  try {
    const data = await statisticsAggregator.getOverview();
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/district-flow", async (req, res) => {
  try {
    const data = await statisticsAggregator.getDistrictFlows();
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/station-utilization", async (req, res) => {
  try {
    const data = await statisticsAggregator.getStationUtilizationList();
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/gap-solved", async (req, res) => {
  try {
    const data = await statisticsAggregator.getGapSolvedByDemand();
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/county-ranking", async (req, res) => {
  try {
    const data = await statisticsAggregator.getCountyFlowRanking();
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "统计失败", error: error.message });
  }
});

router.get("/external-ledger", async (req, res) => {
  try {
    const result = await dispatchService.getExternalDispatchStatistics();
    res.json(result);
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "省外台账统计失败", error: error.message });
  }
});

router.get("/cost-analysis", async (req, res) => {
  try {
    const { startDate, endDate, isExternal } = req.query;
    const data = await statisticsAggregator.getCostAnalysis({
      startDate,
      endDate,
      isExternal,
    });
    res.json({ code: 200, data, message: "success" });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, message: "成本分析失败", error: error.message });
  }
});

module.exports = router;
