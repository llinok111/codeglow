import type { Db } from './db.js';
import { withTransaction } from './db.js';
import {
  addDaysToDateOnly,
  DAY_MS,
  formatLocalDate,
  localEndOfDay,
  localStartOfDay,
  makeToken,
} from './utils.js';

interface SeedEventPlan {
  campaignId: string;
  creativeId: string;
  key: string;
  impressions: number;
  clicks: number;
  impressionCost: number;
  clickCost: number;
}

export function seedIfEmpty(db: Db, now: number = Date.now()): boolean {
  const row = db.prepare('SELECT COUNT(*) AS count FROM advertisers').get() as { count: number } | undefined;
  if (row && row.count > 0) return false;

  const today = formatLocalDate(now);
  const startedAt = now - 2 * 60 * 60 * 1000;
  const houseRequests = 600;
  const seedRequests = [
    {
      key: 'nimbus',
      campaignId: 'cmp_nimbus_cpm',
      creativeId: 'cr_nimbus_1',
      impressions: 4200,
      clicks: 84,
      impressionCost: 4_000,
      clickCost: 0,
    },
    {
      key: 'pulse',
      campaignId: 'cmp_pulse_cpc',
      creativeId: 'cr_pulse_1',
      impressions: 2400,
      clicks: 54,
      impressionCost: 0,
      clickCost: 400_000,
    },
    {
      key: 'linecraft',
      campaignId: 'cmp_linecraft_flat',
      creativeId: 'cr_linecraft_1',
      impressions: 3600,
      clicks: 38,
      impressionCost: 0,
      clickCost: 0,
    },
    {
      key: 'domainharbor',
      campaignId: 'cmp_domainharbor_cpm',
      creativeId: 'cr_domainharbor_1',
      impressions: 1600,
      clicks: 22,
      impressionCost: 4_000,
      clickCost: 0,
    },
  ] satisfies SeedEventPlan[];

  withTransaction(db, () => {
    const insertAdvertiser = db.prepare(
      'INSERT INTO advertisers (id, name, contact, created_at) VALUES (?, ?, ?, ?)',
    );
    const insertCampaign = db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_id, name, objective, placement, target_devices_json, topics_json, billing_model,
        budget_micros, spent_micros, unit_price_micros, weight, start_at, end_at, start_date, end_date,
        status, review_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertCreative = db.prepare(`
      INSERT INTO creatives (
        id, campaign_id, title, description, cta_text, landing_url, icon_url, image_url,
        review_status, review_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 1) Nimbus Cloud — CPM, active, no topic targeting (eligible for non-personalized delivery)
    const nimbusStart = addDaysToDateOnly(today, -7);
    const nimbusEnd = addDaysToDateOnly(today, 23);
    insertAdvertiser.run('adv_nimbus_cloud', 'Nimbus Cloud', 'partners@nimbuscloud.example.com', now - 20 * DAY_MS);
    insertCampaign.run(
      'cmp_nimbus_cpm', 'adv_nimbus_cloud', 'Nimbus Cloud · New customer cloud servers', 'Sign-ups', 'chat_top_banner',
      JSON.stringify(['desktop', 'mobile']), JSON.stringify([]), 'cpm', 200_000_000, 0, 4_000_000, 5,
      localStartOfDay(nimbusStart), localEndOfDay(nimbusEnd), nimbusStart, nimbusEnd,
      'active', 'Creative and landing page verified', now - 8 * DAY_MS, now - 30 * 60 * 1000,
    );
    insertCreative.run(
      'cr_nimbus_1', 'cmp_nimbus_cpm',
      'Nimbus Cloud: 2 vCPU / 4 GB servers from $5/mo',
      'Elastic cloud servers for developers with usage-based billing and one-click deploys. New accounts get 40% off the first year.',
      'Claim offer', 'https://example.com/nimbus-cloud?utm_source=codeglow&utm_medium=chat_banner',
      null, null, 'approved', 'Creative and landing page verified', now - 8 * DAY_MS, now - 8 * DAY_MS,
    );

    // 2) Pulse API — CPC, active, topic-targeted (personalized delivery only)
    const pulseStart = addDaysToDateOnly(today, -3);
    const pulseEnd = addDaysToDateOnly(today, 27);
    insertAdvertiser.run('adv_pulse_api', 'Pulse API', 'partner@pulseapi.example.com', now - 12 * DAY_MS);
    insertCampaign.run(
      'cmp_pulse_cpc', 'adv_pulse_api', 'Pulse API · Team workspace', 'Product trial', 'chat_top_banner',
      JSON.stringify(['desktop', 'mobile']), JSON.stringify(['api', 'backend']), 'cpc', 120_000_000, 0, 400_000, 4,
      localStartOfDay(pulseStart), localEndOfDay(pulseEnd), pulseStart, pulseEnd,
      'active', 'API tooling creative approved', now - 4 * DAY_MS, now - 45 * 60 * 1000,
    );
    insertCreative.run(
      'cr_pulse_1', 'cmp_pulse_cpc',
      'Pulse API: one dashboard for every third-party API',
      'Shared keys, request logs, and usage alerts for your team. Integrate in 5 minutes with a 14-day free trial.',
      'Start free trial', 'https://example.com/pulse-api?ref=codeglow',
      null, null, 'approved', 'API tooling creative approved', now - 4 * DAY_MS, now - 4 * DAY_MS,
    );

    // 3) Linecraft Icons — flat, active, no topic targeting (eligible for non-personalized delivery)
    const linecraftStart = addDaysToDateOnly(today, -10);
    const linecraftEnd = addDaysToDateOnly(today, 20);
    insertAdvertiser.run('adv_linecraft_icons', 'Linecraft Icons', 'hello@linecraft.example.com', now - 18 * DAY_MS);
    insertCampaign.run(
      'cmp_linecraft_flat', 'adv_linecraft_icons', 'Linecraft Icons · Annual membership', 'Brand awareness', 'chat_top_banner',
      JSON.stringify(['desktop', 'mobile']), JSON.stringify([]), 'flat', 399_000_000, 0, 399_000_000, 3,
      localStartOfDay(linecraftStart), localEndOfDay(linecraftEnd), linecraftStart, linecraftEnd,
      'active', 'Flat-rate contract; icon license verified', now - 11 * DAY_MS, now - 60 * 60 * 1000,
    );
    insertCreative.run(
      'cr_linecraft_1', 'cmp_linecraft_flat',
      'Linecraft Icons: 3,000+ commercial-use line icons',
      'Covers development, marketing, and design workflows. SVG, React, and Vue components with unlimited team seats.',
      'View icons', 'https://example.com/linecraft-icons',
      null, null, 'approved', 'Flat-rate contract; icon license verified', now - 11 * DAY_MS, now - 11 * DAY_MS,
    );

    // 4) Domain Harbor — CPM, paused (ready for the admin to re-activate), topic-targeted
    const harborStart = addDaysToDateOnly(today, -5);
    const harborEnd = addDaysToDateOnly(today, 25);
    insertAdvertiser.run('adv_domain_harbor', 'Domain Harbor', 'sales@domainharbor.example.com', now - 9 * DAY_MS);
    insertCampaign.run(
      'cmp_domainharbor_cpm', 'adv_domain_harbor', 'Domain Harbor · .dev domain launch offer', 'Sign-ups', 'chat_top_banner',
      JSON.stringify(['desktop', 'mobile']), JSON.stringify(['domain-hosting', 'devops']), 'cpm', 100_000_000, 0, 4_000_000, 2,
      localStartOfDay(harborStart), localEndOfDay(harborEnd), harborStart, harborEnd,
      'paused', 'Creative approved; paused by admin for scheduling', now - 6 * DAY_MS, now - 2 * 60 * 60 * 1000,
    );
    insertCreative.run(
      'cr_domainharbor_1', 'cmp_domainharbor_cpm',
      'Domain Harbor: .dev and .app domains from $9/year',
      'Free privacy protection and DNS management, with one-click binding for Pages and container services.',
      'Search domains', 'https://example.com/domain-harbor',
      null, null, 'approved', 'Creative approved', now - 6 * DAY_MS, now - 6 * DAY_MS,
    );

    // 5) Aurora Terminal — pending review application, topic-targeted
    const auroraStart = today;
    const auroraEnd = addDaysToDateOnly(today, 29);
    insertAdvertiser.run('adv_aurora_terminal', 'Aurora Terminal', 'dev@aurora.example.com', startedAt);
    insertCampaign.run(
      'cmp_aurora_pending', 'adv_aurora_terminal', 'Aurora Terminal · Education discount application', 'Sign-ups', 'chat_top_banner',
      JSON.stringify(['desktop', 'mobile']), JSON.stringify(['devops', 'cli-tools']), 'cpm', 150_000_000, 0, 4_000_000, 3,
      localStartOfDay(auroraStart), localEndOfDay(auroraEnd), auroraStart, auroraEnd,
      'pending_review', '', startedAt, startedAt,
    );
    insertCreative.run(
      'cr_aurora_1', 'cmp_aurora_pending',
      'Aurora Terminal Pro: free upgrade for students and teachers',
      'A smoother SSH / SFTP client with local AI completion. Verify with an .edu email to claim a year of Pro.',
      'Apply for discount', 'https://example.com/aurora-terminal-edu',
      null, null, 'pending', '', startedAt, startedAt,
    );

    // House ad (fallback)
    db.prepare(`
      INSERT INTO house_ads (id, advertiser_name, title, description, cta_text, landing_url, icon_url, weight, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'hs_codeglow', 'CodeGlow', 'Want your developer product here?',
      'CodeGlow ad slots are open for direct bookings: CPM, CPC, or flat plans, human review, transparent reporting.',
      'Advertise', 'https://example.com/codeglow/advertise', null, 1, 1, now - 30 * DAY_MS,
    );

    // Historical delivery events so the admin dashboard shows realistic data on first launch.
    // Every historical token is cryptographically random and already expired, so it cannot be replayed.
    const insertRequest = db.prepare(`
      INSERT INTO ad_requests (token, session_id, placement, device, campaign_id, creative_id, house_ad_id, outcome, reason, personalized, created_at, expires_at)
      VALUES (?, ?, 'chat_top_banner', ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `);
    const insertImpression = db.prepare(`
      INSERT INTO impressions (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, personalized, created_at)
      VALUES (?, ?, ?, ?, ?, 'chat_top_banner', ?, 0, ?)
    `);
    const insertClick = db.prepare(`
      INSERT INTO clicks (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, created_at)
      VALUES (?, ?, ?, ?, ?, 'chat_top_banner', ?, ?)
    `);

    const windowStart = now - 6 * DAY_MS;
    const windowEnd = now - 5 * 60 * 1000;

    for (const plan of seedRequests) {
      for (let i = 0; i < plan.impressions; i += 1) {
        const token = makeToken('sd');
        const sessionId = `seed-${plan.key}-${i % 640}`;
        const device = i % 3 === 0 ? 'mobile' : 'desktop';
        const requestAt = Math.floor(windowStart + ((i + 0.5) * (windowEnd - windowStart)) / plan.impressions);
        insertRequest.run(
          token, sessionId, device, plan.campaignId, plan.creativeId, null,
          'paid', 'eligible', requestAt, requestAt,
        );
        insertImpression.run(
          token, plan.campaignId, plan.creativeId, null, sessionId, plan.impressionCost, requestAt + 1000,
        );
        if (i < plan.clicks) {
          insertClick.run(
            token, plan.campaignId, plan.creativeId, null, sessionId, plan.clickCost,
            requestAt + 15_000 + (i % 9) * 500,
          );
        }
      }
    }

    for (let j = 0; j < houseRequests; j += 1) {
      const requestAt = Math.floor(windowStart + ((j + 0.5) * (windowEnd - windowStart)) / houseRequests);
      insertRequest.run(
        null, `seed-house-${j}`, j % 4 === 0 ? 'mobile' : 'desktop', null, null, 'hs_codeglow',
        'house', 'no_campaign', requestAt, null,
      );
    }

    db.prepare(`
      UPDATE campaigns
      SET spent_micros =
        COALESCE((SELECT SUM(cost_micros) FROM impressions WHERE impressions.campaign_id = campaigns.id), 0) +
        COALESCE((SELECT SUM(cost_micros) FROM clicks WHERE clicks.campaign_id = campaigns.id), 0)
    `).run();
  });

  return true;
}
