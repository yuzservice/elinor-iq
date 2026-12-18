import type { ProductStatus } from "../products/types";

export type Band = "great" | "good" | "mid" | "bad" | null;
export type PostKind = "reel" | "carousel" | "image";
export type PostSegment = "star" | "viral_low" | "hidden_gem" | "fix";

export type PulseStatus = {
  last_sync_at: string | null;
  hours_since_sync: number | null;
  stale: boolean;
  last_error: string;
  covers: { ok: number; pending: number; failed: number; expired: number; skipped: number; relay_configured: boolean; last_relay_error: string };
  has_data: boolean;
  ai_enabled: boolean;
  handle: string;
  followers_count?: number | null;
  total_posts?: number;
};

export type PostCardProduct = {
  position: number;
  code: string;
  line?: string;
  title: string | null;
  price: number | null;
  status: ProductStatus | null;
  matched: boolean;
  weighted_views: number;
  thumb: string | null;
  since_post_units: number;
  since_post_revenue: number;
  since_post_online_units: number;
  since_post_online_revenue: number;
  total_units: number;
  total_revenue: number;
  total_online_units: number;
  total_online_revenue: number;
  total_branch_units?: number;
  total_branch_revenue?: number;
};

export type PostCard = {
  id: number;
  url: string;
  caption: string;
  kind: PostKind;
  group: "reel" | "slide";
  published_at: string;
  local_date: string;
  hour: number;
  minute: number;
  weekday: number;
  views: number | null;
  reach: number | null;
  saves: number | null;
  shares: number | null;
  er?: number | null;
  skip_rate: number | null;
  duration_s: number | null;
  score: number | null;
  band: Band;
  fresh: boolean;
  brand: boolean;
  codes: string[];
  thumb: string | null;
  primary?: boolean;
  segment?: PostSegment;
  products?: PostCardProduct[];
};

export type KpiCard = {
  key: "views" | "reach" | "er" | "skip";
  value: number | null;
  previous: number | null;
  change_pct: number | null;
  good: boolean | null;
  lower_better: boolean;
  spark: (number | null)[];
};

export type PulseTask = { id: number; title: string; reason: string; rule: string; done: boolean; done_by: string | null; done_at: string | null };

export type PulseHome = {
  date: string;
  brief: { text: string; created_at: string; source: string } | null;
  weekly_insights?: { text: string; chips: string[] };
  kpis: { cards: KpiCard[]; posts: number; from: string; to: string };
  tasks: PulseTask[];
  star: PostCard | null;
  yesterday: PostCard[];
  medians: { reel: number | null; slide: number | null };
  status: PulseStatus;
};

export type PostList = {
  results: PostCard[];
  total: number;
  page: number;
  per_page: number;
  counts: Record<"all" | "reel" | "slide" | "brand", number>;
  segment_counts?: Record<"all" | PostSegment, number>;
  medians: { reel: number | null; slide: number | null };
};

export type PostProduct = {
  position: number;
  code: string;
  line: string;
  caption_price: number | null;
  share: number;
  weighted_views: number;
  matched: boolean;
  title: string | null;
  price: number | null;
  dupes: number | null;
  status: ProductStatus | null;
  units_28: number | null;
  revenue_28: number | null;
  since_post_units?: number;
  since_post_revenue?: number;
  since_post_online_units?: number;
  since_post_online_revenue?: number;
  total_units?: number;
  total_revenue?: number;
  total_online_units?: number;
  total_online_revenue?: number;
  thumb: string | null;
};

export type PostDetail = PostCard & {
  likes: number | null;
  comments: number | null;
  follows: number | null;
  profile_views: number | null;
  er: number | null;
  avg_watch_ms: number | null;
  is_ad: boolean;
  metrics_updated_at: string | null;
  cover: string | null; // original cover; `thumb` is the 600 px list copy
  group_median: number | null;
  page_medians: { comments: number | null; shares: number | null; saves: number | null; skip: number | null };
  skip_target: number;
  growth: { day: number; date: string; views: number | null }[];
  growth_complete: boolean;
  tracking_since: string | null;
  autopsy: string;
  products: PostProduct[];
};

export type ProductRow = {
  code: string;
  title: string | null;
  price: number | null;
  thumb: string | null;
  dupes: number | null;
  status: ProductStatus | null;
  units_28: number | null;
  revenue_28: number | null;
  total_units?: number;
  total_revenue?: number;
  total_online_units?: number;
  total_online_revenue?: number;
  posts: number;
  primary_posts: number;
  weighted_views: number;
  weighted_saves: number;
  best: { post_id: number; score: number } | null;
  line: string;
};

export type ProductList = { matched: ProductRow[]; unmatched: ProductRow[]; posts_with_codes: number };
export type ProductDetail = ProductRow & { matched: boolean; post_cards: PostCard[] };

export type HoursData = {
  group: "reel" | "all";
  cells: { weekday: number; hour: number; score: number; posts: number; band: Band; faded: boolean }[];
  weekdays: { weekday: number; label: string; score: number | null; posts: number }[];
  headline: {
    noon_median: number | null;
    night_median: number | null;
    noon_vs_night_pct: number | null;
    night_posts: number;
    posts: number;
    best_weekday: string | null;
    worst_weekday: string | null;
  };
};

export type PulseInsights = {
  takeaways: string[];
  stories: {
    available: boolean;
    days: number;
    total_stories: number;
    totals: { views: number; reach: number; replies: number; link_clicks: number; shares: number };
    stories: {
      id: number;
      media_type: string;
      caption: string;
      published_at: string;
      local_date: string;
      views: number | null;
      reach: number | null;
      replies: number | null;
      shares: number | null;
      link_clicks: number | null;
      exits: number | null;
      products: { code: string; title: string | null; central_stock: number | null }[];
    }[];
  };
  funnel: {
    days: number;
    from: string;
    to: string;
    current: {
      reach: number;
      profile_views: number;
      link_taps: number;
      follows: number;
      unfollows: number;
      net_follows: number;
      online_orders: number;
      online_revenue: number;
      profile_per_1k_reach: number | null;
      link_per_profile_pct: number | null;
      orders_per_link_pct: number | null;
    };
    deltas: {
      reach_pct: number | null;
      profile_views_pct: number | null;
      link_taps_pct: number | null;
      online_orders_pct: number | null;
      online_revenue_pct: number | null;
    };
    previous: {
      reach: number;
      profile_views: number;
      link_taps: number;
      follows: number;
      unfollows: number;
      online_orders: number;
      online_revenue: number;
    };
    series: {
      date: string;
      reach: number | null;
      profile_views: number | null;
      link_taps: number | null;
      follows: number | null;
      unfollows: number | null;
    }[];
  };
  velocity: {
    post_id: number;
    url: string;
    caption: string;
    group: "reel" | "slide";
    age_days: number;
    views: number | null;
    baseline_views: number;
    velocity_ratio: number;
    low_stock: boolean;
    products: { code: string; title: string | null; central_stock: number | null }[];
  }[];
  format_lab: {
    durations: {
      key: string;
      label: string;
      count: number;
      median_views: number | null;
      median_skip: number | null;
      median_save_rate: number | null;
      median_watch_s: number | null;
      median_score: number | null;
    }[];
    caption_price: {
      key: string;
      label: string;
      count: number;
      median_views: number | null;
      median_saves: number | null;
      median_save_rate: number | null;
      median_er: number | null;
      median_score: number | null;
    }[];
  };
  opportunities: {
    code: string;
    title: string;
    status: ProductStatus | null;
    units_28: number;
    revenue_28: number;
    central_stock: number | null;
    days_since_post: number | null;
  }[];
  top_revenue_posts: {
    post_id: number;
    caption: string;
    group: "reel" | "slide";
    views: number | null;
    online_units: number;
    online_revenue: number;
    rpm: number | null;
    codes: string[];
  }[];
  audience: {
    available: boolean;
    updated_at: string | null;
    ig_cities: { name: string; share: number | null }[];
    buyer_cities: { name: string; orders: number; share_pct: number }[];
  };
};
