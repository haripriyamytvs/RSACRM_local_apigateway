import { Router, Request, Response } from "express";
import axios from "axios";
import config from "../config/config.json";
import authMiddleware from "../middlewares/auth.middleware";
import fs from "fs";
import path from "path";
const router = Router();
import Utils from "../lib/utils";

//API with endpoint
const reportServiceUrl = `${config.reportService.host}:${config.reportService.port}/${config.reportService.version}/${config.reportService.serviceAccess.report}`;
const reportServiceBaseUrl = `${config.reportService.host}:${config.reportService.port}/${config.reportService.version}`;
const endpoint = config.reportService.endpoint;

router.post("/getReportList", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = req.body;

    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.getReportList}`,
      data
    );
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/getReportColumns", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = req.body;

    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.getReportColumns}`,
      data
    );
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/reportExport", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = req.body;
    data.authUserRoleId = req.authUserRoleId;
    data.authUserId = req.authUserId;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.reportExport}`,
      data
    );
    if (response.data.success) {
      const dir = "./document/report";
      const dateFormatted = new Date().toISOString().replace(/:/g, "-");

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const buffer = Buffer.from(response.data.data.buffer);
      const filePath = path.join(
        dir,
        `${response.data.data.excelName}-${dateFormatted}.xlsx`
      );

      await fs.promises.writeFile(filePath, buffer as Uint8Array);
      res.status(200).json({
        success: response.data.success,
        message: response.data.message,
        path: filePath,
      });
    } else {
      res.status(200).json(response.data);
    }
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

// Report Favourites
router.get("/favourites", authMiddleware, async (req: any, res: any) => {
  try {
    const reportId = req.query.reportId;
    const userId = req.authUserId;
    const response = await axios.get(`${reportServiceUrl}/favourites`, {
      params: { reportId, userId },
    });
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/favourites", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = { ...req.body, userId: req.authUserId };
    const response = await axios.post(`${reportServiceUrl}/favourites`, data);
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.delete("/favourites/:id", authMiddleware, async (req: any, res: any) => {
  try {
    const response = await axios.delete(
      `${reportServiceUrl}/favourites/${req.params.id}`
    );
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

// Report Download Requests (queue)
router.post("/requestExport", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = { ...req.body };
    const authUserId = Number(req.authUserId);
    const authUserRoleId = Number(req.authUserRoleId);
    if (Number.isNaN(authUserId) || Number.isNaN(authUserRoleId)) {
      return res.status(403).json({
        success: false,
        error: "Authentication context is invalid; cannot queue report.",
      });
    }
    data.authUserId = authUserId;
    data.authUserRoleId = authUserRoleId;
    data.requestedByName = req.authUserData?.name ?? null;
    if (data.reportId == null || data.reportId === "") {
      return res.status(400).json({
        success: false,
        error: "The report id field is mandatory.",
      });
    }
    data.reportId = Number(data.reportId);
    const response = await axios.post(
      `${reportServiceUrl}/requestExport`,
      data
    );
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.get("/downloadRequests", authMiddleware, async (req: any, res: any) => {
  try {
    const offset = req.query.offset ?? 0;
    const limit = req.query.limit ?? 10;
    const search = req.query.search;
    const userId = req.authUserId;
    const authUserRoleId = req.authUserRoleId;
    const response = await axios.get(`${reportServiceUrl}/downloadRequests`, {
      params: { userId, offset, limit, ...(authUserRoleId != null && { authUserRoleId }), ...(search && { search }) },
    });
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/processReportQueue", async (req: any, res: any) => {
  let requestRow: any = null;
  try {
    const nextRes = await axios.get(
      `${reportServiceUrl}/downloadRequests/nextPending`
    );
    if (
      !nextRes.data.success ||
      !nextRes.data.data
    ) {
      return res.status(200).json({
        success: true,
        message: "No pending report requests",
      });
    }
    requestRow = nextRes.data.data;
    // payload may be a JSON string (e.g. from DB/Sequelize) or already an object
    let payload =
      typeof requestRow.payload === "string"
        ? JSON.parse(requestRow.payload)
        : { ...requestRow.payload };
    // Ensure required fields for reportExport; coerce numbers; fallback authUserId from request row if missing (e.g. old queued request)
    if (payload.reportId != null) payload.reportId = Number(payload.reportId);
    if (payload.authUserId == null || payload.authUserId === "")
      payload.authUserId = Number(requestRow.requestedByUserId);
    if (payload.authUserRoleId != null)
      payload.authUserRoleId = Number(payload.authUserRoleId);
    if (
      payload.authUserId == null ||
      Number.isNaN(Number(payload.authUserId)) ||
      payload.authUserRoleId == null ||
      Number.isNaN(Number(payload.authUserRoleId)) ||
      payload.reportId == null ||
      Number.isNaN(Number(payload.reportId))
    ) {
      await axios.patch(
        `${reportServiceUrl}/downloadRequests/${requestRow.id}`,
        {
          status: "Failed",
          errorMessage:
            "Missing required fields (reportId, authUserId or authUserRoleId). Cannot generate report.",
        }
      );
      return res.status(200).json({
        success: false,
        message: "Report request invalid",
        error: "Missing required fields for report export.",
      });
    }
    const exportRes = await axios.post(
      `${reportServiceUrl}/${endpoint.reportExport}`,
      payload
    );
    if (!exportRes.data.success) {
      const errorMessage =
        exportRes.data.error ||
        (Array.isArray(exportRes.data.errors)
          ? exportRes.data.errors.join("; ")
          : "Report generation failed");
      await axios.patch(
        `${reportServiceUrl}/downloadRequests/${requestRow.id}`,
        { status: "Failed", errorMessage }
      );
      return res.status(200).json({
        success: false,
        message: "Report generation failed",
        error: errorMessage,
      });
    }
    const dir = "./document/report";
    const dateFormatted = new Date().toISOString().replace(/:/g, "-");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const buffer = Buffer.from(exportRes.data.data.buffer);
    const filePath = path.join(
      dir,
      `${exportRes.data.data.excelName}-${dateFormatted}.xlsx`
    );
    await fs.promises.writeFile(filePath, buffer as Uint8Array);
    await axios.patch(
      `${reportServiceUrl}/downloadRequests/${requestRow.id}`,
      { status: "Completed", filePath }
    );
    res.status(200).json({
      success: true,
      message: "Report generated",
      data: { id: requestRow.id, path: filePath },
    });
  } catch (error: any) {
    if (requestRow?.id) {
      const errorMessage =
        error?.response?.data?.error ||
        error?.message ||
        String(error);
      await axios.patch(
        `${reportServiceUrl}/downloadRequests/${requestRow.id}`,
        { status: "Failed", errorMessage }
      ).catch(() => { });
    }
    Utils.handleAxiosError(error, res);
  }
});

router.post("/downloadRequests/deleteOlderThan", async (req: any, res: any) => {
  try {
    const days =
      req.body?.days ??
      req.query?.days ??
      process.env.REPORT_DOWNLOAD_RETENTION_DAYS ??
      30;

    // Get file paths of old requests from report-service, then delete files from this gateway's disk
    const pathsRes = await axios.get(
      `${reportServiceUrl}/downloadRequests/pathsOlderThan`,
      { params: { days } }
    );
    if (pathsRes.data?.success && Array.isArray(pathsRes.data?.data?.filePaths)) {
      for (const filePath of pathsRes.data.data.filePaths) {
        if (!filePath || typeof filePath !== "string") continue;
        const resolvedPath = path.isAbsolute(filePath) ? filePath : path.resolve(filePath);
        try {
          if (fs.existsSync(resolvedPath)) {
            fs.unlinkSync(resolvedPath);
          }
        } catch (err: any) {
          console.error(`Failed to remove report file at ${resolvedPath}:`, err?.message);
        }
      }
    }

    const response = await axios.post(
      `${reportServiceUrl}/downloadRequests/deleteOlderThan`,
      {},
      { params: { days } }
    );
    res.json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.get("/seeder/reports", async (req: any, res: any) => {
  try {
    let url = `${reportServiceUrl}/${endpoint.seeders.getAllSeeders}/reports`;
    const response: any = await axios.get(url);
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.get("/seeder/reportColumns", async (req: any, res: any) => {
  try {
    let url = `${reportServiceUrl}/${endpoint.seeders.getAllSeeders}/reportColumns`;
    const response: any = await axios.get(url);
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.get("/seeder/reportQueryBuilder", async (req: any, res: any) => {
  try {
    let url = `${reportServiceUrl}/${endpoint.seeders.getAllSeeders}/reportQueryBuilder`;
    const response: any = await axios.get(url);
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/mobileAppUsageReport/sync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncMobileAppUsageReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

// NOT USED
router.post(
  "/vdm/mobileAppUsageReport/download",
  authMiddleware,
  async (req: any, res: any) => {
    try {
      const data = req.body;
      const response = await axios.post(
        `${reportServiceUrl}/${endpoint.downloadVdmMobileAppUsageReport}`,
        data
      );

      if (response.data.success) {
        const dir = "./document/report";

        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        const buffer = Buffer.from(response.data.data.data);
        const dateFormatted = new Date().toISOString().replace(/:/g, "-");
        const filePath = path.join(
          dir,
          `mobile-app-usage-report-${dateFormatted}.${response.data.format}`
        );

        await fs.promises.writeFile(filePath, buffer as Uint8Array);

        //In here you getting error report link also (If Error in Excel)
        res.status(200).json({
          success: response.data.success,
          message: response.data.message,
          path: filePath,
        });
      } else {
        //If It In Case You Getting Buffer Data or Respond Here You must be Check the Excel Validation (If New Validation Add)
        res.status(200).json(response.data);
      }
    } catch (error: any) {
      Utils.handleAxiosError(error, res);
    }
  }
);

router.post("/removeOldReports", async (req: Request, res: Response) => {
  try {
    const data: any = req.body;
    const response = await Utils.removeAllFiles("./document/report");
    return res.status(200).json(response);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/aspRejectionReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAspRejectionReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/autoAllocatedAspReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAutoAllocatedAspReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/loginLogoutReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncLoginLogoutReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/aspPortalSyncCallsReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAspPortalSyncCallsReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/interactionReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncInteractionReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/attendanceReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAttendanceReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/reminderReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncReminderReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/mechanicStatusReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncMechanicStatusReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/aspActivityReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAspActivityReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/customerFeedbackReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncCustomerFeedbackReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/agentProductivityReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncAgentProductivityReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/serviceSummaryReport/getOverall", authMiddleware, async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.getServiceSummaryReport}`,
      data
    );
    res.json(response.data);
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: "Internal server error" });
  }
});

router.get("/serviceSummaryReport/filterDetails", authMiddleware, async (req: any, res: any) => {
  try {
    const response = await axios.get(
      `${reportServiceUrl}/serviceSummaryReport/filterDetails`
    );
    res.json(response.data);
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: "Internal server error" });
  }
});

router.post("/serviceSummaryReport/export", authMiddleware, async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/serviceSummaryReport/export`,
      data,
      { responseType: 'arraybuffer' }
    );

    // Forward headers from report service
    res.setHeader('Content-Type', response.headers['content-type'] || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', response.headers['content-disposition'] || `attachment; filename=Service_Summary_Report_${new Date().toISOString().split('T')[0]}.xlsx`);

    res.send(Buffer.from(response.data));
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: "Internal server error" });
  }
});

router.post("/ownPatrolContributionReport/getData", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/ownPatrolContributionReport/getData`,
      data
    );
    res.json(response.data);
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: error.message });
  }
});

router.get("/ownPatrolContributionReport/filterDetails", authMiddleware, async (req: any, res: any) => {
  try {
    const response = await axios.get(
      `${reportServiceUrl}/ownPatrolContributionReport/filterDetails`
    );
    res.json(response.data);
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: "Internal server error" });
  }
});

router.post("/ownPatrolContributionReport/export", authMiddleware, async (req: any, res: any) => {
  try {
    const data: any = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/ownPatrolContributionReport/export`,
      data
    );
    if (response.data.success) {
      const buffer = Buffer.from(response.data.data.buffer, 'base64');
      const fileName = `${response.data.data.excelName}.xlsx`;

      // Set headers for file download
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Content-Length', buffer.length);

      // Send the buffer directly as response
      res.status(200).send(buffer);
    } else {
      res.status(200).json(response.data);
    }
  } catch (error: any) {
    res.status(error.response?.status || 500).json(error.response?.data || { success: false, error: error.message });
  }
});

router.post("/clientReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncClientReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/clientReportWithMobileNumberSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncClientReportWithMobileNumber}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/caseReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncCaseReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/exceptionReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncExceptionReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/financialReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncFinancialReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

router.post("/activityReportSync", async (req: any, res: any) => {
  try {
    const data = req.body;
    const response = await axios.post(
      `${reportServiceUrl}/${endpoint.syncActivityReport}`,
      data
    );
    res.status(200).json(response.data);
  } catch (error: any) {
    Utils.handleAxiosError(error, res);
  }
});

//Export router;
export default router;
