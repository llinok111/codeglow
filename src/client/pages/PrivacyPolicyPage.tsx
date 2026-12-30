import { useEffect } from 'react';
import { SubpageShell } from '../components/SubpageShell.js';
import { useI18n } from '../lib/i18n.js';

export function PrivacyPolicyPage() {
  const { t } = useI18n();

  useEffect(() => {
    document.title = t('Privacy Policy · CodeGlow', '隐私政策 · CodeGlow');
    return () => {
      document.title = t('CodeGlow — AI Coding Assistant', 'CodeGlow · AI 编程助手');
    };
  }, [t]);

  return (
    <SubpageShell active="privacy" className="legal-page">
      <main className="legal-main" data-testid="privacy-policy-page">
        <div className="legal-hero">
          <span className="section-kicker">{t('Legal', '法律文件')}</span>
          <h1>{t('Privacy Policy', '隐私政策')}</h1>
          <p className="legal-meta">
            {t('Last updated: December 29, 2026 · Effective: December 29, 2026', '最后更新：2026 年 12 月 29 日 · 生效日期：2026 年 12 月 29 日')}
          </p>
          <div className="legal-callout">
            <strong>{t('Template notice', '模板说明')}</strong>
            <p>
              {t(
                'This document is a draft template for informational purposes only and does not constitute legal advice. Replace all bracketed placeholders (such as [Company Name], [Contact Email], and [Company Address]) and have qualified counsel review it before launch.',
                '本文件为草稿模板，仅供参考，不构成法律意见。上线前请替换所有方括号占位符（如 [Company Name]、[Contact Email]、[Company Address]），并由专业律师审阅。',
              )}
            </p>
            <p>{t('This policy is provided in English; the English version governs.', '本政策以英文提供，以英文版本为准。')}</p>
          </div>
        </div>

        <article className="legal-body">
          <section>
            <h2>1. Overview</h2>
            <p>
              [Company Name] ("we", "us", or "our") operates CodeGlow, an AI coding assistant web application that
              displays clearly labeled advertising in a dedicated card above the chat composer. This Privacy Policy
              explains what information we process when you use CodeGlow, why we process it, and the choices you have.
            </p>
            <p>
              CodeGlow does not require an account. Chats are stored in your browser's local storage and are sent to our
              server only to generate an AI reply. Ads are separate from AI answers and never change AI responses.
            </p>
          </section>

          <section>
            <h2>2. Advertising and sponsored content</h2>
            <ul>
              <li>
                <strong>Self-hosted direct-sold ads.</strong> Ads are delivered by our own ad server from advertisers we
                review manually. We do not load third-party ad networks, tracking pixels, or data brokers.
              </li>
              <li>
                <strong>Always labeled.</strong> Every ad card shows an "Ad" badge and the advertiser's name, and offers
                a "Why this ad?" explanation and a close ("×") button.
              </li>
              <li>
                <strong>Non-personalized by default.</strong> Unless you explicitly opt in to personalized ads, ad
                selection uses only the placement, interface language, device class, and frequency capping. We do not
                use your conversation to choose non-personalized ads.
              </li>
              <li>
                <strong>Consent-gated personalization.</strong> If you choose "Accept all" or enable personalized ads in
                Privacy Settings, we extract a small set of allowlisted developer topic tags (for example "Databases" or
                "Frontend") from up to the last three user messages after an assistant reply. We store only the topic
                tags — never the raw chat text — for up to 24 hours, associated with a random per-tab session identifier.
              </li>
              <li>
                <strong>Sensitive topics are excluded.</strong> If a message touches sensitive categories (such as
                health, religion, politics, sexual orientation, race or ethnicity, union membership, genetic or biometric
                data, financial hardship, minors, gambling, alcohol/tobacco/drugs, crime/legal, or other sensitive
                topics), we discard all topic tags and store none of the matched words.
              </li>
              <li>
                <strong>Global Privacy Control.</strong> If your browser sends a Global Privacy Control signal, we treat
                it as a binding opt-out of personalized advertising and do not use chat topics.
              </li>
              <li>
                <strong>No sale or sharing.</strong> We do not sell or share your personal information for
                cross-context behavioral advertising.
              </li>
            </ul>
          </section>

          <section>
            <h2>3. Information we process</h2>
            <table className="legal-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>What it includes</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Ad session identifier</td>
                  <td>A random value stored in your tab's sessionStorage (no cookies, no fingerprinting).</td>
                  <td>Frequency capping, impression/click deduplication, billing accuracy, and linking your consent
                    choice to your session.</td>
                </tr>
                <tr>
                  <td>Consent record</td>
                  <td>Consent version, whether personalized ads are on or off, Global Privacy Control signal, and
                    timestamps.</td>
                  <td>To honor your choices and demonstrate compliance.</td>
                </tr>
                <tr>
                  <td>Topic tags (opt-in only)</td>
                  <td>Up to five allowlisted topic keys (for example <code>databases</code>), an expiry timestamp
                    (24 hours), and the session identifier. Raw messages are never stored or logged for ads.</td>
                  <td>To match topic-targeted ads when you have enabled personalized ads.</td>
                </tr>
                <tr>
                  <td>Ad events</td>
                  <td>Ad request, impression, and click records (token, campaign, session identifier, cost, timestamp,
                    and whether the impression was personalized).</td>
                  <td>Delivery, frequency capping, billing, and aggregate reporting.</td>
                </tr>
                <tr>
                  <td>Chat content</td>
                  <td>Messages you send to the AI assistant, processed to generate a reply. In local Mock mode no external
                    model is called. With an OpenAI-compatible provider, messages are sent to the configured provider.</td>
                  <td>Providing the AI coding assistant. Chat history stays in your browser's local storage.</td>
                </tr>
                <tr>
                  <td>Operational logs</td>
                  <td>Structured access logs containing method, path, status code, and duration.</td>
                  <td>Security and reliability. We do not log query strings, request bodies, tokens, session identifiers,
                    or chat content.</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>4. Cookies and local storage</h2>
            <table className="legal-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Purpose</th>
                  <th>Retention</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><code>cg_ad_session_v1</code></td>
                  <td>sessionStorage</td>
                  <td>Random ad session identifier for frequency capping and billing integrity.</td>
                  <td>Until the tab is closed</td>
                </tr>
                <tr>
                  <td><code>cg_consent_v1</code></td>
                  <td>localStorage</td>
                  <td>Remembers your privacy choice in this browser so the banner is not shown again.</td>
                  <td>Until you clear it or delete your ad data</td>
                </tr>
                <tr>
                  <td><code>cg_lang_v1</code></td>
                  <td>localStorage</td>
                  <td>Interface language preference (English or Chinese).</td>
                  <td>Until you clear it</td>
                </tr>
                <tr>
                  <td><code>cg_chat_sessions_v1</code>, <code>cg_chat_current_v1</code></td>
                  <td>localStorage</td>
                  <td>Stores your own chat history in your browser. Never used for ad targeting.</td>
                  <td>Until you clear it</td>
                </tr>
              </tbody>
            </table>
            <p>
              We do not set third-party cookies, tracking pixels, or session-replay scripts. Before you make a privacy
              choice, no paid ads are shown (only a house ad or no ad).
            </p>
          </section>

          <section>
            <h2>5. Legal bases</h2>
            <p>
              Where the GDPR or ePrivacy rules apply, we rely on your <strong>consent</strong> for personalized
              advertising and topic extraction, and on our <strong>legitimate interests</strong> in security, fraud
              prevention, frequency capping, and accurate billing for strictly necessary ad delivery. Where the CCPA/CPRA
              applies, we do not sell or share personal information, and we honor Global Privacy Control.
            </p>
          </section>

          <section>
            <h2>6. Your choices and rights</h2>
            <ul>
              <li>
                <strong>Change or withdraw consent.</strong> Open <a href="/privacy-settings">Privacy Settings</a> to
                turn personalized ads on or off. Withdrawing consent immediately deletes stored topic tags.
              </li>
              <li>
                <strong>Delete my ad data.</strong> Use the "Delete my ad data" button in Privacy Settings to delete
                your consent record and any stored topic tags for this session.
              </li>
              <li>
                <strong>Do Not Sell or Share My Personal Information.</strong> We do not sell or share personal
                information; the same control turns personalized ads off.
              </li>
              <li>
                <strong>Global Privacy Control.</strong> When your browser sends a GPC signal, personalized ads are off
                and the control is disabled until you change your browser setting.
              </li>
              <li>
                <strong>Other rights.</strong> Depending on your location, you may request access, correction, deletion,
                or portability, or object to processing, by emailing [Contact Email]. Because CodeGlow has no accounts,
                we may not be able to identify your session without the identifier stored in your browser.
              </li>
            </ul>
          </section>

          <section>
            <h2>7. Data retention</h2>
            <ul>
              <li>Topic tags: up to 24 hours from extraction, or until you withdraw consent or delete your ad data.</li>
              <li>Consent record: until you delete your ad data or as required to demonstrate compliance.</li>
              <li>Ad request, impression, and click records: retained for billing, reporting, and fraud prevention.</li>
              <li>Access logs: retained for a short operational period and contain no chat content or tokens.</li>
            </ul>
          </section>

          <section>
            <h2>8. Children's privacy</h2>
            <p>
              CodeGlow is intended for developers and is not directed to children under 16 (or under 13 in the United
              States). We do not knowingly collect personal information from children, and we block sensitive topics
              related to minors from ad personalization.
            </p>
          </section>

          <section>
            <h2>9. Security and international transfers</h2>
            <p>
              We use HTTPS in production, security headers, rate limiting, and least-privilege access. Data may be
              processed in the country where our hosting provider operates; where required, we use appropriate
              safeguards for international transfers.
            </p>
          </section>

          <section>
            <h2>10. Changes to this policy</h2>
            <p>
              We may update this policy from time to time. When we make material changes, we will update the "Last
              updated" date and, where required, ask for your choices again.
            </p>
          </section>

          <section>
            <h2>11. Contact us</h2>
            <p>
              [Company Name]<br />
              [Company Address]<br />
              Email: [Contact Email]
            </p>
          </section>

          <section>
            <h2>12. Disclaimer</h2>
            <p>
              This Privacy Policy is a template for informational purposes only and does not constitute legal advice.
              Have qualified counsel review and adapt it before publishing.
            </p>
          </section>
        </article>
      </main>
    </SubpageShell>
  );
}
