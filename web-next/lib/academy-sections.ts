// Plan 29-14 (D-29-14-06), 9-section Operations Academy mapping with
// hand-written one-line descriptions per guide. Articles may appear in
// multiple sections when domain overlaps.
// Slug -> matches the /api/reference-guides response.

export interface AcademySection {
  title: string;
  slugs: string[];
}

// Short, card-friendly descriptions (~90-110 chars) so every card fits the
// same height without truncation. Edits to the API guide descriptions do
// NOT affect what renders here.
export const ACADEMY_DESCRIPTIONS: Record<string, string> = {
  "280e": "How IRS §280E limits deductions for cannabis businesses and what it means for structuring and tax planning.",
  "accounting": "Cost-of-goods accounting mechanics, chart-of-accounts patterns, and 471 elections that hold up under audit.",
  "analytics-category-product": "Cannabis category and product analytics: ABC analysis, GMROI, menu engineering, velocity, batch-level reads.",
  "analytics-compliance-audit": "Cannabis-unique compliance analytics: Metrc reconciliation, shrinkage variance, age-verification, audit readiness.",
  "analytics-customer-deep": "Cannabis customer analytics in depth: RFM, cohort retention, LTV modeling, churn prediction, propensity scoring.",
  "analytics-data-stack": "The cannabis data stack: POS, Metrc, loyalty, warehouse layer, identity resolution, and pipeline discipline.",
  "analytics-financial-reconciliation": "POS-to-bank reconciliation, cash-room variance, voids and refunds, and the cannabis cash-business discipline.",
  "analytics-forecasting-statistics": "Cannabis demand forecasting, seasonality, A/B testing, control charts, and the statistical literacy operators need.",
  "analytics-foundations": "Analytics foundations for cannabis retail: dashboard architecture, KPI hierarchy, and the analytics maturity model.",
  "analytics-kpi-library": "The cannabis retail KPI encyclopedia: definitions, formulas, benchmarks, and cannabis adaptations per metric.",
  "analytics-marketing-attribution": "Cannabis marketing attribution: multi-touch models, SMS funnels, and the constrained-channels reality.",
  "analytics-operating-cadence": "The daily, weekly, monthly, quarterly analytics cadence that turns dashboards into operating decisions.",
  "analytics-pitfalls-governance": "Analytics failure modes, governance, and the annual audit framework for cannabis retail data.",
  "analytics-pricing-markdown": "Cannabis pricing analytics: elasticity, markdown optimization, PMV decomposition, and competitive pricing reads.",
  "analytics-real-estate-site": "Cannabis real-estate analytics: trade-area definition, cannibalization, store-grade scoring, new-store revenue forecast.",
  "analytics-reports-dashboards": "Designing cannabis retail dashboards that drive decisions: operational, tactical, strategic, governance layers.",
  "analytics-store-operations": "Cannabis floor-ops analytics: traffic, conversion, dwell time, queue management, daypart productivity.",
  "analytics-vendor-supplier": "Cannabis vendor analytics: scorecards, fill rates, lead-time variability, and joint-business-plan performance.",
  "associations": "National and state cannabis trade associations, who they represent, what they lobby for, how to engage.",
  "awards": "Major cannabis awards and competitions, what judges evaluate, and how recognition flows into shelf velocity.",
  "banking": "Why cannabis banking is hard, current solutions, and how to evaluate banking partners for a licensed operation.",
  "benchmarks": "Canonical cannabis retail benchmarks, definitions, segmentation, sources, and measurement bases.",
  "brand-building": "How cannabis brands are built, positioning, story, consistency, and the channels that actually move brand.",
  "brands": "Reference directory of established cannabis brands, parent companies, and which categories they compete in.",
  "budtender-frameworks": "Consultation scripts and question frameworks that turn budtenders into trusted product advisors.",
  "buildout-costs": "Typical buildout cost ranges by market, line-item breakdowns, and where operators overspend or underspend.",
  "cannabinoids": "The cannabinoid encyclopedia, THC, CBD, minors, and the emerging compounds drivers need to speak to.",
  "need-states": "Consumer need-state mapping (relief, relaxation, focus, sleep) and how to match SKUs to what the customer actually came in for.",
  "cannabis-tourism": "Canna-tourism markets, lounge-friendly states, and the experiences that draw out-of-state consumers.",
  "cash-handling": "Cash-room SOPs, till procedures, deposit controls, and the internal checks that reduce shrink risk.",
  "categories": "Canonical cannabis category taxonomy, flower, pre-roll, concentrate, edible, and everything in between.",
  "coa-testing": "How to read a Certificate of Analysis, which tests matter, and what common COA issues signal about a vendor.",
  "compensation": "Compensation benchmarks across cannabis retail roles, typical comp structures, and equity considerations.",
  "compliance-metrc": "Metrc day-to-day operations, intake, transfers, adjustments, and the compliance traps that trigger fines.",
  "concentrates-extraction": "Extraction methods, solventless, hydrocarbon, CO2, distillate, and what each method produces and costs.",
  "consumption-lounges": "Consumption-lounge licensing, operating requirements, and which state programs are actually viable.",
  "consumption-methods": "Inhalation, ingestion, sublingual, topical, onset, duration, bioavailability, and typical dosing guidance.",
  "cultivation": "Cultivation literacy for retail teams, photoperiod vs auto, indoor vs sun, and how growing shapes product.",
  "customer-kpis": "Customer-side KPIs every dispensary tracks, frequency, AOV, retention, loyalty engagement, and LTV.",
  "customer-personas": "Ten actionable cannabis-consumer personas, their motivations, objections, and how budtenders should approach each.",
  "delivery-emerging": "Emerging cannabis delivery models, cross-docking, aggregator apps, and what's legal where.",
  "delivery-operations": "Delivery-ops playbook, routing, driver safety, manifests, and the metrics that matter for profitability.",
  "delivery-ops-models": "The build/buy/blend fork: in-house fleet vs 3PL vs marketplace, the data-and-margin tradeoff, and when each wins.",
  "delivery-ops-licensing": "The operator's delivery licensing decisions: opt-in, license classes, caps, and the compliance-party-of-record reality.",
  "delivery-ops-fleet-drivers": "Driver lifecycle hire-to-retire: W2 vs gig and 1099 risk, badging, comp and tips, scheduling, performance, and retention.",
  "delivery-ops-dispatch-routing": "The daily operating engine: dispatch board, batching, route optimization, peak queues, and the manifest-aware handoff.",
  "delivery-ops-economics": "The last-mile P&L under 280E: cost-per-delivery, contribution margin, fee and minimum-basket design, and break-even.",
  "delivery-ops-in-transit-compliance": "The compliance spine in motion: manifests, GPS trail, at-door age-reverification, the locked-box rule, and Metrc re-induction.",
  "delivery-ops-tech-stack": "The delivery tech spine: dispatch platforms, driver apps, GPS telematics, manifest integration, and the build-vs-buy call.",
  "delivery-ops-customer-experience": "The compliant at-door moment: ETAs and windows, the age-verified handoff, tipping, refusals, and reorder retention.",
  "delivery-ops-safety-loss-prevention": "Drivers and cash on the road: COD exposure, robbery and duress protocols, vehicle security, and insurance.",
  "delivery-ops-launch-playbook": "Standing up delivery from zero: the 30-60-90 milestone chain, pilot-zone design, the unit-economics gate, and scaling triggers.",
  "delivery-regulations": "State-by-state delivery regulations, manifests, vehicle rules, driver limits, and compliance traps.",
  "discount-architecture": "EDLP vs High-Low pricing strategy for cannabis, and the promotional tactics that ride on top of each.",
  "discount-calendar-operations": "Building the cannabis promo year: 4/20, brand-day cadence, batch-exit timing, and counter discipline.",
  "discount-compliance": "State-by-state discount rules, marketing boundaries, inducement-vs-promotion, and the audit-safe promo.",
  "discount-economics": "The real cost of a markdown under 280E: margin defense, cannibalization, and the discount P&L model.",
  "discount-mechanics": "The tactical catalog of cannabis discount mechanics, design rules, and the 280E impact of each.",
  "discount-measurement": "Measuring discount performance: incrementality tests, cannibalization math, and the promotion dashboard.",
  "education": "Formal and informal cannabis education programs, accreditations, curricula, and which actually build skill.",
  "entourage-effect": "The entourage effect, what's evidence-based, what's marketing, and how to talk about it responsibly.",
  "events": "Major cannabis industry events and trade shows, who attends, what they're for, and how to get value out of them.",
  "financial-kpis": "Financial KPIs for dispensary operators, GMROI, gross margin, contribution margin, and operating leverage.",
  "glossary": "Plain-language glossary of cannabis retail terminology, industry jargon, regulatory terms, and product language.",
  "hemp-cbd": "How hemp and CBD regulation interacts with state cannabis programs, farm bill status, intoxicating hemp risk.",
  "hiring-retention": "Hiring and retention playbook for cannabis retail, sourcing, screening, onboarding, and reducing churn.",
  "internal-theft": "Internal theft patterns, sweethearting, till manipulation, void abuse, and the controls that catch them.",
  "inventory-kpis": "Inventory-side KPIs, turns, days-of-supply, stockouts, shrink, and margin contribution by category.",
  "inventory-planning": "Inventory planning for dispensaries, assortment breadth, depth, reorder points, and cash-flow trade-offs.",
  "lab-selection": "How to pick a testing lab, accreditation, turnaround, pricing, and what reliable COA output looks like.",
  "lab-testing-operations": "Lab-testing ops for operators, sampling rules, failure handling, retests, and keeping a batch in spec.",
  "labeling": "Labeling and packaging compliance by state, what has to appear, font sizes, symbols, and child-resistance requirements.",
  "labor-relations": "Cannabis labor relations, union activity, labor-peace agreements, and workforce rules unique to the industry.",
  "lease-considerations": "Cannabis lease red flags, landlord consent, use clauses, federal-illegality carveouts, and exit rights.",
  "legality": "State-by-state cannabis legality, adult-use, medical, or prohibition, updated with current program status.",
  "licensing": "Licensing reference, cultivation, retail, distribution, fee structures, caps, and social equity paths.",
  "marketing-regulations": "State-by-state marketing and advertising rules, what channels are legal, audience thresholds, and claim limits.",
  "opening-dispensary": "End-to-end playbook for opening a dispensary, licensing, real estate, buildout, staffing, launch.",
  "org-structures": "Dispensary org structures at different scales, role definitions, reporting lines, span of control.",
  "payment-processing": "Cannabis payment processing landscape, PIN debit, ACH, cashless ATM, and the risks of each.",
  "pos-comparison": "Head-to-head comparison of major cannabis POS platforms, features, pricing, and migration considerations.",
  "pricing": "Pricing intelligence, tier structures, compliance on discounts, and how to stress-test margin under pressure.",
  "product-taxonomy": "Canonical cannabis product taxonomy across inhalable, ingestible, topical, and accessory categories.",
  "recalls": "Product recall procedures, state-by-state triggers, communication templates, and operational response.",
  "receiving-qc": "Receiving-dock SOPs, manifest matching, weight verification, COA review, and rejection protocols.",
  "retail-strategy": "Retail strategy fundamentals, assortment, merchandising, pricing, and the metrics that move profit.",
  "sales-kpis": "Sales-side KPIs, sell-through, UPT, conversion, attach rate, and category contribution.",
  "security": "Dispensary security, physical controls, camera coverage, alarm systems, and cybersecurity essentials.",
  "social-consumption-events": "Social consumption events, licensing paths, insurance, operational plan, and community compliance.",
  "social-media-cannabis": "Social media for cannabis brands, platform rules, what gets accounts banned, and compliant growth tactics.",
  "sops": "Dispensary standard operating procedures, the baseline document set every licensed operation should have.",
  "startup-costs": "Realistic startup cost benchmarks by state and license type, the numbers that actually show up on closing.",
  "strains": "Cannabis strain reference, lineage, chemovar profiles, and how to map strains to customer outcomes.",
  "supply-chain": "Cannabis supply chain, cultivation to shelf, the bottlenecks, and where margin accumulates or leaks.",
  "tech-analytics": "Cannabis analytics platforms, what they offer, integration complexity, and which ones justify the spend.",
  "tech-compliance": "Compliance and seed-to-sale platforms beyond Metrc, reconciliation tools and audit support.",
  "tech-crm-loyalty": "CRM and loyalty platforms, how they integrate, what they automate, and how to measure ROI.",
  "tech-delivery": "Delivery-management platforms, dispatch, routing, driver apps, and compliance integrations.",
  "tech-ecommerce": "Cannabis ecommerce platforms, ordering, menu sync, SEO constraints, and conversion performance.",
  "digital-commerce-strategy": "Cannabis digital-commerce strategy: channel mix, branded vs marketplace, the online P&L, and the 280E overlay.",
  "digital-commerce-merchandising": "Online menu merchandising: default sort, filter architecture, product-data quality, on-site search, and visual standards.",
  "digital-commerce-seo": "Cannabis SEO: technical and on-page fundamentals, local search, content-to-commerce, and organic as the primary channel.",
  "digital-commerce-fulfillment": "Online order fulfillment ops: pick-pack, BOPIS and curbside, age-reverification handoff, and the delivery boundary.",
  "digital-commerce-marketplaces": "Marketplace strategy and menu syndication: listing economics, data ownership, and ROI.",
  "digital-commerce-cro": "Cannabis CRO: the online funnel, cart abandonment, age-gate drop-off, limit-aware checkout UX, and A/B testing.",
  "digital-commerce-payments": "Cannabis online payments: PIN debit, ACH, cashless ATM, crypto, pay-at-pickup, surcharges, and the conversion drag.",
  "digital-commerce-marketing": "Cannabis digital marketing: the Google/Meta ad-ban reality, SMS, email, programmatic, affiliate, and the legal channels.",
  "digital-commerce-integration": "Cannabis menu-sync plumbing: POS to storefront to marketplace, the oversell problem, identity, and the data stack.",
  "digital-commerce-analytics": "Digital-commerce measurement: the online KPI set, funnel and channel dashboards, attribution, and the cannabis caveats.",
  "tech-overview": "High-level map of the cannabis tech ecosystem, POS, ecomm, CRM, compliance, analytics, and delivery.",
  "tech-pos": "Cannabis POS platforms, feature set, pricing, integration breadth, and the tradeoffs of each major vendor.",
  "tech-signage": "Digital signage and menu-board platforms, content management, menu sync, and hardware considerations.",
  "terpenes": "Terpene encyclopedia, dominant terps, aroma profiles, and the evidence behind common effect claims.",
  "trends": "Cannabis market trends and forecasting, category growth rates, demographic shifts, and emerging formats.",
  "vertical-integration": "Vertical integration strategy, when it wins, when it traps capital, and how to evaluate expanding scope.",
  "waste-management": "Cannabis waste, what has to be destroyed, how, and the documentation that keeps you compliant.",
  "zoning-regulations": "State and local zoning rules, setbacks, buffer zones, and the overlays that kill or enable a site.",

  // Plan 29-13: cross-industry playbooks
  "age-restricted-operations": "Alcohol and tobacco retail playbooks translated into cannabis age-verification, refusal-of-service, and compliance posture.",
  "loyalty-retention": "Retention economics across DTC, QSR, and grocery loyalty programs, with CAC/LTV math, tier design, and what actually moves repeat visits.",
  "loyalty-economics": "Cannabis loyalty unit economics: CAC, LTV, redemption cost under 280E, share-of-wallet shift, and program P&L modeling.",
  "loyalty-program-architecture": "Concrete cannabis program architecture: tier thresholds, reward ladders, redemption mechanics, member journey, and design rules.",
  "loyalty-operations": "Running a cannabis loyalty program: enrollment, SMS cadence, campaign calendar, staff attribution, churn rescue, reporting cadence.",
  "loyalty-segmentation-personalization": "Segmenting cannabis members into actionable cohorts and personalizing offers without crossing state privacy rules.",
  "menu-engineering": "Kasavana-Smith menu-engineering matrix applied to cannabis assortment, with stars, plowhorses, puzzles, dogs, and anchor-vs-niche tiering.",
  "merchandising-planogramming": "Grocery, pharmacy, and alcohol planogram playbooks covering shelf architecture, cross-sell adjacencies, and eye-line merchandising.",
  "omnichannel": "Unified customer profile patterns from DTC, QSR, and athleisure, with online-to-store conversion and the data plumbing that powers it.",
  "pharmacy-consultative-retail": "Pharmacy, Apple Genius, and Sephora consultative-retail models adapted to the long-arc budtender relationship.",
  "store-design-flow": "Apple, Sephora, Warby Parker, REI, and Aesop store-design patterns translated to cannabis retail flow and consultation zones.",
  "adjacent-delivery-models": "Food, alcohol, and grocery delivery playbooks (DoorDash, Drizly, Instacart) translated for cannabis delivery operations.",
  "dark-stores-micro-fulfillment": "Dark-store and micro-fulfillment architectures from grocery and QSR, adapted to cannabis delivery economics.",
  "regulated-delivery-cx": "Regulated-delivery CX patterns covering age-verified handoff, tipping, reorder retention, and unboxing moments that rebuild trust.",
  "route-optimization-driver-management": "Driver management and route optimization patterns from parcel, gig, and CPG logistics applied to cannabis delivery.",

  // Plan 29-13: training, foundational modules
  "cannabis-101": "Foundational cannabis science for every customer-facing dispensary role, covering cannabinoids, terpenes, and the basics that unlock every sale.",
  "cash-pos-basics": "Cash handling and POS workflow training, covering drawer open, transaction flow, refund and void process, and the discipline that reduces shrink.",
  "compliance-fundamentals": "Compliance training for every role, covering ID verification, Metrc basics, purchase limits, labeling, recalls, and when to escalate.",
  "customer-service-basics": "Customer service foundation covering the greet, qualifying questions, recommendation framing, objection handling, and cross-sell discipline.",
  "product-knowledge": "Product taxonomy, consumption methods, concentrate forms, and cultivation literacy for every customer-facing dispensary role.",
  "retail-culture": "Cultural and reputational training covering professional talk, stereotype avoidance, medical-vs-adult-use customer differences, and social equity.",
  "safety-deescalation": "Personal safety and de-escalation training covering situational awareness, recognizing escalation, refusing service, and post-incident protocol.",

  // Plan 29-13: training, role-specific guides
  "assistant-manager": "Role training for assistant managers, covering operational ownership, labor management, escalation handling, and the bridge to the store manager.",
  "budtender": "Role training for budtenders, covering the consultation arc, product knowledge depth, upsell discipline, and customer-trust economics.",
  "compliance-manager": "Role training for compliance managers, covering Metrc administration, state-audit readiness, SOP enforcement, and corrective-action patterns.",
  "inventory-manager": "Role training for inventory managers, covering receiving, cycle counts, shrink investigation, reorder-point discipline, and menu velocity.",
  "lead-budtender": "Role training for lead budtenders, covering floor leadership, mentorship, consultation coaching, and the escalation chain to shift lead.",
  "receptionist-checkin": "Role training for reception and check-in staff, covering ID verification, queue management, de-escalation at the door, and greet discipline.",
  "security-guard": "Role training for security guards, covering situational awareness, conflict prevention, incident documentation, and compliance with state armed and unarmed rules.",
  "shift-lead": "Role training for shift leads, covering floor coverage, till oversight, associate coaching, and the hand-off to assistant manager and GM.",
  "store-manager-gm": "Role training for store managers and GMs, covering P&L ownership, staff hiring and development, vendor management, and compliance accountability."
};

export const ACADEMY_SECTIONS: AcademySection[] = [
  {
    title: "Retail Operations",
    slugs: [
      "sops",
      "receiving-qc",
      "inventory-planning",
      "internal-theft",
      "cash-handling",
      "security",
      "waste-management",
      "recalls",
      "org-structures",
      "buildout-costs",
      "startup-costs",
      "lease-considerations",
      // #342: Discounts & Promotions cluster (EDLP/High-Low + tactics).
      "discount-architecture",
      "discount-economics",
      "discount-mechanics",
      "discount-calendar-operations",
      "discount-compliance",
      "discount-measurement",
      // #343: Operational Analytics cluster (16-article complete-expert curriculum).
      "analytics-foundations",
      "analytics-data-stack",
      "analytics-reports-dashboards",
      "analytics-operating-cadence",
      "analytics-category-product",
      "analytics-pitfalls-governance",
      "analytics-kpi-library",
      "analytics-forecasting-statistics",
      "analytics-customer-deep",
      "analytics-pricing-markdown",
      "analytics-vendor-supplier",
      "analytics-compliance-audit",
      "analytics-store-operations",
      "analytics-financial-reconciliation",
      "analytics-marketing-attribution",
      "analytics-real-estate-site",
      "benchmarks"
    ]
  },
  {
    title: "Compliance & Legal",
    slugs: [
      "compliance-metrc",
      "280e",
      "legality",
      "zoning-regulations",
      "labeling",
      "licensing",
      "marketing-regulations",
      "labor-relations",
      "lab-testing-operations",
      "lab-selection"
    ]
  },
  {
    title: "Staff & Training",
    slugs: [
      "budtender-frameworks",
      "hiring-retention",
      "compensation",
      "customer-personas",
      "customer-kpis",
      "education",
      "coa-testing",
      // Plan 29-13: core training modules published alongside reference content.
      "cannabis-101",
      "customer-service-basics",
      "product-knowledge",
      "compliance-fundamentals",
      "cash-pos-basics",
      "safety-deescalation",
      "retail-culture",
      // Plan 29-13: role-specific training guides.
      "budtender",
      "lead-budtender",
      "shift-lead",
      "assistant-manager",
      "store-manager-gm",
      "inventory-manager",
      "compliance-manager",
      "receptionist-checkin",
      "security-guard"
    ]
  },
  {
    title: "Product Knowledge",
    slugs: [
      "cannabinoids",
      "terpenes",
      "strains",
      "categories",
      "product-taxonomy",
      "concentrates-extraction",
      "consumption-methods",
      "entourage-effect",
      "hemp-cbd",
      "cultivation",
      "need-states",
      "glossary"
    ]
  },
  {
    title: "Finance & Banking",
    slugs: [
      "accounting",
      "banking",
      "payment-processing",
      "financial-kpis",
      "sales-kpis",
      "inventory-kpis",
      "pricing"
    ]
  },
  {
    title: "Technology",
    slugs: [
      "tech-overview",
      "tech-pos",
      "pos-comparison",
      "tech-ecommerce",
      "digital-commerce-strategy",
      "digital-commerce-merchandising",
      "digital-commerce-seo",
      "digital-commerce-fulfillment",
      "digital-commerce-marketplaces",
      "digital-commerce-cro",
      "digital-commerce-payments",
      "digital-commerce-marketing",
      "digital-commerce-integration",
      "digital-commerce-analytics",
      "tech-crm-loyalty",
      "tech-delivery",
      "tech-compliance",
      "tech-analytics",
      "tech-signage"
    ]
  },
  {
    title: "Marketing & Brand",
    slugs: [
      "brand-building",
      "brands",
      "social-media-cannabis",
      "retail-strategy",
      "trends",
      "cannabis-tourism"
    ]
  },
  {
    title: "Delivery & Distribution",
    slugs: [
      "delivery-ops-models",
      "delivery-ops-licensing",
      "delivery-ops-fleet-drivers",
      "delivery-ops-dispatch-routing",
      "delivery-ops-economics",
      "delivery-ops-in-transit-compliance",
      "delivery-ops-tech-stack",
      "delivery-ops-customer-experience",
      "delivery-ops-safety-loss-prevention",
      "delivery-ops-launch-playbook",
      "delivery-operations",
      "delivery-regulations",
      "delivery-emerging",
      "supply-chain",
      "vertical-integration",
      "opening-dispensary"
    ]
  },
  {
    title: "Events & Community",
    slugs: [
      "events",
      "awards",
      "associations",
      "consumption-lounges",
      "social-consumption-events"
    ]
  },
  {
    // Plan 29-13: cross-industry playbooks. Operator-grade content that imports
    // retail/delivery playbooks from adjacent industries and adapts them
    // for cannabis.
    title: "Cross-Industry Playbooks",
    slugs: [
      "pharmacy-consultative-retail",
      "store-design-flow",
      "merchandising-planogramming",
      "menu-engineering",
      "loyalty-retention",
      "loyalty-economics",
      "loyalty-program-architecture",
      "loyalty-operations",
      "loyalty-segmentation-personalization",
      "omnichannel",
      "age-restricted-operations",
      "adjacent-delivery-models",
      "dark-stores-micro-fulfillment",
      "regulated-delivery-cx",
      "route-optimization-driver-management"
    ]
  }
];

/** Resolve a short card description for the slug. Falls back to empty
 *  string if we don't have a handwritten blurb yet.
 */
export function descriptionForSlug(slug: string): string {
  return ACADEMY_DESCRIPTIONS[slug] ?? "";
}
