// Sample data for the public demo. Every company and person here is made up.
// Dates are relative to today, so the demo always looks current.

const pad = n => String(n).padStart(2, "0");
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// [company, role, stage, appliedDaysAgo, extra]
const APPS = [
  ["Lumen Health", "Founder's Associate", "interview", 16, { interview: -2, contact: "Mara Lindqvist", priority: "High", source: "Referral", location: "Berlin", salary: "€55–65k", tl: [[16, "Applied"], [11, "Recruiter screen booked", "stage"], [6, "Screen went well, case study next"], [3, "Case interview set", "stage"]] }],
  ["Northwind Robotics", "Product Manager, Fleet", "interview", 21, { interview: -5, contact: "Jonas Kreuzer", priority: "High", source: "LinkedIn", location: "Munich", tl: [[21, "Applied"], [14, "Hiring manager call", "stage"], [8, "Take-home submitted"]] }],
  ["Tidewater Energy", "GTM Associate", "screening", 9, { contact: "Selin Aydın", source: "Company Website", location: "Hamburg", notes: "Async video screen due Friday.", tl: [[9, "Applied"], [4, "Video screen invite", "mail"]] }],
  ["Kettle & Co", "Growth Marketing Manager", "screening", 12, { source: "Indeed", location: "Remote (DE)", tl: [[12, "Applied"], [5, "Questionnaire received", "mail"]] }],
  ["Parcelwise", "Business Development Rep, DACH", "applied", 13, { source: "LinkedIn", location: "Berlin", contactEmail: "talent@parcelwise.example" }],
  ["Orbitly", "Junior Product Manager", "applied", 15, { source: "join.com", location: "Cologne" }],
  ["Fernhill Studio", "Brand & Events Manager", "applied", 4, { source: "Company Website", location: "Berlin" }],
  ["Quillstack", "Product Marketing Manager", "applied", 2, { source: "LinkedIn", location: "Remote", priority: "Medium" }],
  ["Halden Mobility", "Founder's Associate, Ops", "applied", 6, { source: "Referral", location: "Munich", contact: "Theo Brandt", followUp: -1 }],
  ["Saffron AI", "AI Native Marketer", "applied", 1, { source: "Indeed", location: "Berlin" }],
  ["Brightloop", "Partner Growth Manager EMEA", "applied", 3, { source: "LinkedIn", location: "Amsterdam" }],
  ["Meridian Labs", "Venture Development", "applied", 11, { source: "Company Website", location: "Munich", followUp: 0, salary: "€50–70k + equity" }],
  ["Copperfield Bank", "Innovation Manager", "applied", 18, { source: "Xing", location: "Frankfurt" }],
  ["Atlas Freight", "Commercial Manager", "offer", 34, { contact: "Ines Vogel", priority: "High", source: "Recruiter", location: "Hamburg", salary: "€62k", tl: [[34, "Applied"], [27, "Phone screen", "stage"], [19, "Onsite with VP Sales", "stage"], [5, "Verbal offer", "stage"]] }],
  ["Pinecrest Software", "Associate Product Manager", "rejected", 25, { tl: [[25, "Applied"], [17, "Not moving forward", "mail"]] }],
  ["Glasshouse", "Founders Associate - Product & AI", "rejected", 20, { tl: [[20, "Applied"], [18, "Rejected after screen", "mail"]] }],
  ["Vantage Grid", "Revenue Operations Analyst", "rejected", 28, { tl: [[28, "Applied"], [21, "Rejected", "mail"]] }],
  ["Cobalt Insurance", "Product Owner", "rejected", 31, { tl: [[31, "Applied"], [20, "Rejected", "mail"]] }],
  ["Driftwood", "Project Manager", "rejected", 24, { tl: [[24, "Applied"], [22, "Rejected", "mail"]] }],
  ["Sundial Media", "Social Creative", "rejected", 36, { tl: [[36, "Applied"], [30, "Rejected", "mail"]] }],
  ["Marlow Analytics", "BI Analyst", "closed", 40, { notes: "Position filled internally.", tl: [[40, "Applied"], [33, "Position filled", "mail"]] }],
  ["Ember Foods", "Merchandising Analyst", "rejected", 22, { tl: [[22, "Applied"], [19, "Rejected", "mail"]] }],
  ["Ridgeway Consulting", "Associate Strategy Consultant", "rejected", 27, { tl: [[27, "Applied"], [19, "Needs fluent German", "mail"]] }],
  ["Nimbus Payments", "Founder's Associate - AI & Growth", "wishlist", null, { priority: "High", location: "Berlin", url: "https://example.com/jobs/nimbus" }],
  ["Hollow Pine", "Head of Partnerships (Junior)", "wishlist", null, { location: "Remote" }],
];

const PEOPLE = [
  ["Mara Lindqvist", "Lumen Health", "Talent Partner", "Recruiter", 3, 14],
  ["Jonas Kreuzer", "Northwind Robotics", "Head of Product", "Hiring manager", 8, 14],
  ["Ines Vogel", "Atlas Freight", "VP Sales", "Hiring manager", 5, 7],
  ["Theo Brandt", "Halden Mobility", "Co-founder", "Founder", 19, 30],
  ["Selin Aydın", "Tidewater Energy", "Recruiter", "Recruiter", 4, 14],
  ["Priya Natarajan", "Saffron AI", "Product Lead", "Network", 34, 30],
  ["Lukas Reiter", "Ex-colleague", "Senior PM at Orbitly", "Referral", 61, 60],
  ["Amara Okafor", "Startup Mentor Circle", "Angel investor", "Mentor", 40, 30],
  ["Felix Moreau", "Brightloop", "Partnerships Director", "Network", 95, 90],
  ["Hanna Sørensen", "Meridian Labs", "Venture Partner", "Network", 12, 30],
];

export function demoData() {
  const apps = {}, contacts = {};
  const cid = {};
  PEOPLE.forEach(([name, company, title, kind, last, every], i) => {
    const id = "demo_c" + i; cid[name] = id;
    contacts[id] = { name, company, title, kind, last: ago(last), every, email: name.toLowerCase().split(" ")[0].normalize("NFD").replace(/[^a-z]/g, "") + "@" + company.toLowerCase().replace(/[^a-z]/g, "") + ".example", notes: "", log: [{ d: ago(last), t: "Talked" }] };
  });
  APPS.forEach(([company, role, stage, d, x], i) => {
    const id = "demo_a" + i;
    const log = (x.tl || (d != null ? [[d, "Applied"]] : [[3, "Saved"]])).map(([n, t, k]) => ({ d: ago(n), t, k }));
    apps[id] = {
      company, role, stage, applied: d != null ? ago(d) : "",
      priority: x.priority || "", source: x.source || "", location: x.location || "", salary: x.salary || "",
      contact: x.contact || "", contactId: x.contact ? cid[x.contact] || "" : "", contactEmail: x.contactEmail || "",
      interview: x.interview != null ? ago(x.interview) : "", followUp: x.followUp != null ? ago(x.followUp) : "",
      url: x.url || "", notes: x.notes || "", log, lastTouch: log[log.length - 1].d, everScreen: ["screening", "interview", "offer"].includes(stage) || (x.tl || []).some(([, t]) => /screen|interview|offer|case study|onsite|take-home/i.test(t)),
    };
  });
  // a sprinkle of extra activity so the heatmap looks lived in
  const extra = [2, 5, 7, 9, 10, 15, 17, 23, 26, 29, 33, 38, 41, 45, 52, 58, 63, 70];
  extra.forEach((n, i) => { const k = "demo_a" + (i % 12); apps[k].log.push({ d: ago(n), t: "Researched company" }); });
  for (const a of Object.values(apps)) a.log.sort((p, q) => p.d.localeCompare(q.d));
  // job posts (short, made up) for the fit score
  const JD = {
    demo_a0: "Founder's Associate at Lumen Health. Work directly with the founders on strategy, fundraising and operations. You will own projects across product, partnerships and go-to-market, build dashboards and KPIs, prepare investor relations material and run market research. Startup experience, strong communication and stakeholder management, SQL or data analysis, and fluent English required. German is a plus. Healthtech interest welcome.",
    demo_a1: "Product Manager, Fleet at Northwind Robotics. Own the roadmap for our fleet software. Run user research with operators, write specs, work with engineering in agile scrum teams using Jira, define OKRs and KPIs, and partner with sales on B2B customers. Experience in product management, SaaS, data analysis and SQL. Robotics, logistics or manufacturing background is a plus. German and English.",
    demo_a2: "GTM Associate at Tidewater Energy. Support our go-to-market team with market research, lead generation, HubSpot CRM hygiene, sales enablement content and partnerships. You know B2B, have strong communication, presentation and Excel skills, and enjoy fast startup work. German C1 required.",
    demo_a7: "Product Marketing Manager at Quillstack. Own positioning, messaging, launches and pricing pages for our B2B SaaS. Run competitive and market research, write copywriting for web and sales, work with product management and sales, and measure performance marketing results in Google Ads and analytics with GA4.",
    demo_a9: "AI Native Marketer at Saffron AI. Build growth experiments with AI and LLM tools, automation, content and social media. Performance marketing across Google Ads and Meta Ads, SEO, A/B testing and analytics. Startup pace, strong copywriting, English.",
    demo_a10: "Partner Growth Manager EMEA at Brightloop. Recruit and grow partnerships across EMEA, negotiation of commercial terms, partner enablement, account management and KPIs reporting in Salesforce. B2B SaaS and business development experience, German and English.",
  };
  for (const [k, v] of Object.entries(JD)) apps[k].jd = v;
  const EX = { demo_a0: 5, demo_a1: 4, demo_a2: 3, demo_a7: 4, demo_a9: 5, demo_a10: 3, demo_a13: 4, demo_a5: 2, demo_a11: 4 };
  for (const [k, v] of Object.entries(EX)) apps[k].excite = String(v);
  apps.demo_a0.tags = "dream, berlin"; apps.demo_a9.tags = "ai, berlin"; apps.demo_a1.tags = "product";
  const T = (t, d, done) => ({ id: "t" + Math.random().toString(36).slice(2, 8), t, due: d == null ? "" : ago(d), done: !!done });
  apps.demo_a0.tasks = [T("Prepare case study slides", -1), T("Read the latest Lumen funding news", 0), T("Send availability to Mara", 3, true)];
  apps.demo_a1.tasks = [T("Rehearse the fleet roadmap story", -3)];
  apps.demo_a13.tasks = [T("Ask for the written offer and benefits", 1)];
  apps.demo_a2.tasks = [T("Record the async video screen", -2)];
  // tags and birthdays on people
  const TG = { demo_c0: "recruiter, berlin", demo_c1: "hiring manager", demo_c2: "hiring manager, hamburg", demo_c3: "founders", demo_c5: "berlin, ai", demo_c6: "alumni", demo_c7: "mentor, founders", demo_c8: "alumni", demo_c9: "founders, munich" };
  for (const [k, v] of Object.entries(TG)) contacts[k].tags = v;
  const bd = n => { const d = new Date(); d.setDate(d.getDate() + n); return `1991-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  contacts.demo_c7.birthday = bd(3); contacts.demo_c9.birthday = bd(40);
  // exact document versions sent, so Documents and Insights have something to show
  const CVV = [
    ["Designer v2 · company palette", "Cream + Electric Blue Editorial"],
    ["Clean Slash v3", "Clean Slash Timeline"],
    ["Designer v1 · company palette", "Designer (company palette)"],
    ["Generic one-page v1", "Generic one-page"],
    ["Corporate Grid v1", "Taupe Corporate Grid"],
  ];
  const cvPick = [0, 1, 0, 1, 3, 3, 2, 0, 1, 0, 1, 2, 4, 0, 3, 3, 3, 4, 3, 3, 4, 3, 4, null, null];
  Object.values(apps).forEach((a, i) => {
    const pick = cvPick[i];
    if (pick == null || !a.applied) return;
    const [version, template] = CVV[pick];
    a.docs = [{ id: "demo_d" + i, kind: "CV", version, template, fileName: "CV-" + a.company.replace(/[^A-Za-z]+/g, "-") + ".pdf", sent: a.applied, primary: true, notes: pick < 3 ? "Tailored bullets and keywords for this role." : "" }];
    if ([0, 1, 7, 9, 13].includes(i)) a.docs.push({ id: "demo_dc" + i, kind: "Cover letter", version: "Cover letter v" + (i % 2 + 1) + " · " + a.company, sent: a.applied, primary: true });
    a.log.push({ d: a.applied, t: "Sent CV: " + version });
    a.log.sort((p, q) => p.d.localeCompare(q.d));
  });
  const profile = "Founder's Associate and product generalist with an engineering master's degree. Product management, roadmap, user research, go-to-market and GTM work for B2B SaaS startups. Performance marketing with Google Ads, Meta Ads, SEO, analytics and A/B testing. Business development, partnerships, negotiation and stakeholder management. Market research, data analysis, SQL, Excel, dashboards and KPIs. Tools: Notion, HubSpot, Figma, Jira. Strong communication and presentation. English fluent, German B2.";
  return { apps, contacts, meta: { goal: 10, demo: true, demoVersion: 3, profile } };
}
