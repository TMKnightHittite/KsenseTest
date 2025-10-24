//Run npm install axios on Terminal

const axios = require("axios");

const API_KEY = "ak_59eee470864b6a3702c04fa1aac27159eb5133c9378340ee";
const BASE_URL = "https://assessment.ksensetech.com/api";
//Trigger with node KsenseTS.js in Terminal

const client = axios.create({
  baseURL: BASE_URL,
  headers: { "x-api-key": API_KEY },
  timeout: 10000,
});

async function fetchPatients(limit = 5, maxPages = 20) { //Can expand if needed. Figured I would add a limit for test purposes
  const patients = [];
  let page = 1;

  while (true) {
    const url = `/patients?page=${page}&limit=${limit}`;
    let attempt = 0;

    while (attempt < 5) {
      try {
        const res = await client.get(url);
        const data = res.data;
        patients.push(...(data.data || []));

        const hasNext = data.pagination?.hasNext;
        console.log(`Page ${page} fetched (${patients.length} total)`);

        if (!hasNext || page >= maxPages) return patients;
        page++;
        await sleep(300);
        break;
      } catch (err) {
        attempt++;
        const status = err.response?.status;
        if ([429, 500, 503].includes(status)) {
          console.warn(`Server issue (${status}) — retrying in ${attempt} sec...`);
          await sleep(attempt * 1000);
          continue;
        }
        console.error(`Error fetching page ${page}:`, err.message);
        break;
      }
    }

    if (attempt >= 5) {
      console.warn("Max retries reached, moving on...");
      page++;
    }
  }
}

function parseBP(bp) {
  if (!bp || !bp.includes("/")) return [null, null];
  try {
    const [s, d] = bp.replace("BP:", "").split("/").map((x) => parseInt(x));
    return [isNaN(s) ? null : s, isNaN(d) ? null : d];
  } catch {
    return [null, null];
  }
}

function bpRisk(bp) {
  const [sys, dia] = parseBP(bp);
  if (sys == null || dia == null) return 0;
  if (sys < 120 && dia < 80) return 1;
  if (sys >= 120 && sys <= 129 && dia < 80) return 2;
  if ((sys >= 130 && sys <= 139) || (dia >= 80 && dia <= 89)) return 3;
  if (sys >= 140 || dia >= 90) return 4;
  return 0;
}

function tempRisk(temp) {
  const t = parseFloat(temp);
  if (isNaN(t)) return 0;
  if (t <= 99.5) return 0;
  if (t >= 99.6 && t <= 100.9) return 1;
  if (t >= 101.0) return 2;
  return 0;
}

function ageRisk(age) {
  const a = parseInt(age);
  if (isNaN(a)) return 0;
  if (a < 40) return 1;
  if (a >= 40 && a <= 65) return 1;
  if (a > 65) return 2;
  return 0;
}

function analyzePatients(patients) {
  const highRisk = [];
  const fever = [];
  const dataIssues = [];

  for (const p of patients) {
    const pid = p.patient_id;
    const bp = p.blood_pressure;
    const temp = p.temperature;
    const age = p.age;

    const [sys, dia] = parseBP(String(bp));
    const t = parseFloat(temp);
    const a = parseInt(age);

    const validBP = sys !== null && dia !== null;
    const validTemp = !isNaN(t);
    const validAge = !isNaN(a);

    if (!(validBP && validTemp && validAge)) dataIssues.push(pid);

    const total = bpRisk(bp) + tempRisk(temp) + ageRisk(age);

    if (total >= 4) highRisk.push(pid);
    if (!isNaN(t) && t >= 99.6) fever.push(pid);
  }

  return { highRisk, fever, dataIssues };
}

async function submitResults(highRisk, fever, dataIssues) {
  const payload = {
    high_risk_patients: highRisk,
    fever_patients: fever,
    data_quality_issues: dataIssues,
  };

  try {
    console.log("\nSubmitting results...");
    const res = await client.post("/submit-assessment", payload, {
      headers: { "Content-Type": "application/json" },
    });
    console.log(JSON.stringify(res.data, null, 2));
  } catch (err) {
    console.error("Submission failed:", err.message);
    if (err.response?.data) console.error(err.response.data);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

(async () => {
  console.log("Fetching patients...");
  const patients = await fetchPatients();
  console.log(`Total patients retrieved: ${patients.length}`);

  const { highRisk, fever, dataIssues } = analyzePatients(patients);

  console.log(`High Risk: ${highRisk.length}`);
  console.log(`Fever: ${fever.length}`);
  console.log(`Data Issues: ${dataIssues.length}`);

  await submitResults(highRisk, fever, dataIssues);
})();
