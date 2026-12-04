import {
  runDomainAudit,
  fixDomainIssues,
} from "../../src/services/domainAuditService.js";

// ✅ GET /api/admin/shops/domain-audit — Coolify-তে কোন domain ভুল app-এ আছে
export const getDomainAudit = async (req, res) => {
  try {
    res.json(await runDomainAudit());
  } catch (err) {
    console.error("❌ getDomainAudit error:", err);
    res.status(500).json({ message: "Domain audit চালানো যায়নি" });
  }
};

// ✅ POST /api/admin/shops/domain-audit/fix — body: { issues: [{ type, host }] }
export const fixDomainAudit = async (req, res) => {
  try {
    const issues = req.body?.issues;
    if (!Array.isArray(issues) || !issues.length) {
      return res.status(400).json({ message: "কোনো issue নির্বাচন করা হয়নি" });
    }

    const result = await fixDomainIssues(issues);
    const message = result.failed.length
      ? `⚠️ কিছু ধাপ ব্যর্থ: ${result.failed.map((f) => f.error).join(", ")}`
      : result.fixed.length
        ? `✅ ${result.fixed.length}টি ডোমেইন ঠিক করা হয়েছে — Coolify restart হতে ১-২ মিনিট লাগতে পারে`
        : "কিছু বদলানো হয়নি (issue-গুলো আর নেই)";

    res.status(result.failed.length ? 207 : 200).json({ ...result, message });
  } catch (err) {
    console.error("❌ fixDomainAudit error:", err);
    res.status(500).json({ message: "Domain ঠিক করা যায়নি" });
  }
};
