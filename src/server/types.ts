export type BillingModel = 'cpm' | 'cpc' | 'flat';

export type CampaignStatus =
  | 'draft'
  | 'pending_review'
  | 'active'
  | 'paused'
  | 'rejected'
  | 'exhausted';

export type CreativeReviewStatus = 'pending' | 'approved' | 'rejected';

export type DeviceType = 'desktop' | 'mobile';

export type Placement = 'chat_top_banner';

export type AdRequestOutcome = 'paid' | 'house' | 'none';

export type ConsentChoice = 'accept_all' | 'reject_non_essential' | 'custom';

export interface AdvertiserRow {
  id: string;
  name: string;
  contact: string;
  created_at: number;
}

export interface CampaignRow {
  id: string;
  advertiser_id: string;
  name: string;
  objective: string;
  placement: string;
  target_devices_json: string;
  topics_json: string;
  billing_model: BillingModel;
  budget_micros: number;
  spent_micros: number;
  unit_price_micros: number;
  weight: number;
  start_at: number;
  end_at: number;
  start_date: string;
  end_date: string;
  status: CampaignStatus;
  review_note: string;
  created_at: number;
  updated_at: number;
}

export interface CampaignWithAdvertiserRow extends CampaignRow {
  advertiser_name: string;
  advertiser_contact: string;
}

export interface CreativeRow {
  id: string;
  campaign_id: string;
  title: string;
  description: string;
  cta_text: string;
  landing_url: string;
  icon_url: string | null;
  image_url: string | null;
  review_status: CreativeReviewStatus;
  review_note: string;
  created_at: number;
  updated_at: number;
}

export interface HouseAdRow {
  id: string;
  advertiser_name: string;
  title: string;
  description: string;
  cta_text: string;
  landing_url: string;
  icon_url: string | null;
  weight: number;
  enabled: number;
  created_at: number;
}

export interface AdRequestRow {
  id: number;
  token: string | null;
  session_id: string;
  placement: string;
  device: DeviceType;
  campaign_id: string | null;
  creative_id: string | null;
  house_ad_id: string | null;
  outcome: AdRequestOutcome;
  reason: string;
  personalized: number;
  created_at: number;
  expires_at: number | null;
}

export interface ConsentRow {
  session_id: string;
  consent_version: string;
  choice: ConsentChoice;
  personalization: number;
  gpc: number;
  created_at: number;
  updated_at: number;
}

export interface AdContextRow {
  session_id: string;
  topics_json: string;
  expires_at: number;
  updated_at: number;
}
