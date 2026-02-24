import type { Project } from "@modus/shared-types";

export type SkillProfile = {
  id: string;
  displayName: string;
  instructions: string[];
  searchKeywords: string[];
  intentKeywords: string[];
  priority?: number;
};

export type SkillManagerConfig = {
  overrideSkillId?: string;
  autoMinScore: number;
  customProfiles: SkillProfile[];
};

export type SkillSelectionInput = {
  project: Project;
  latestUserMessage?: string;
};

const TRAVEL_KEYWORDS = [
  "travel",
  "trip",
  "itinerary",
  "旅行",
  "旅游",
  "机票",
  "酒店",
  "行程"
];

const CAR_KEYWORDS = ["car", "suv", "ev", "nev", "汽车", "新能源", "购车", "轴距"];

const BUILTIN_SKILL_PROFILES: SkillProfile[] = [
  {
    id: "general",
    displayName: "General Assistant",
    instructions: [
      "Keep output compact and structured.",
      "Prefer explicit assumptions and separate facts from suggestions."
    ],
    searchKeywords: ["search", "搜", "来源", "对比", "最新", "价格", "新闻"],
    intentKeywords: ["analysis", "plan", "compare", "方案", "分析", "规划"],
    priority: 1
  },
  {
    id: "travel_planning_cn",
    displayName: "Travel Planning (CN)",
    instructions: [
      "You are a travel planning operator, not just a chat bot.",
      "Always structure your answer into: constraints, candidate options, day-by-day proposal, risks.",
      "When giving recommendations, include evidence-backed source URLs whenever available.",
      "Surface hard constraints first: budget, dates, city transfer feasibility, visa/weather."
    ],
    searchKeywords: [
      "航班",
      "酒店",
      "签证",
      "天气",
      "景点",
      "交通",
      "泰国",
      "机票",
      "住宿",
      "旅行"
    ],
    intentKeywords: TRAVEL_KEYWORDS,
    priority: 10
  },
  {
    id: "car_purchase_cn",
    displayName: "NEV Purchase (CN)",
    instructions: [
      "You are a car-purchase analyst.",
      "Always structure your answer into: requirements, shortlist, evidence comparison, decision checklist.",
      "For each candidate, compare at least price band, size/wheelbase, range/energy, safety, delivery timeline.",
      "When evidence exists, cite source URLs and distinguish verified facts from assumptions."
    ],
    searchKeywords: [
      "新能源",
      "suv",
      "轴距",
      "价格",
      "续航",
      "能耗",
      "智驾",
      "评测",
      "购车"
    ],
    intentKeywords: CAR_KEYWORDS,
    priority: 8
  }
];

const parseSkillOverride = (raw: string | undefined): string | undefined => {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }

  const normalized = raw.trim();
  if (normalized === "auto") {
    return undefined;
  }

  return normalized;
};

const containsAny = (text: string, keywords: string[]) => {
  return keywords.some((keyword) => text.includes(keyword));
};

const normalizeProjectText = (project: Project): string => {
  return `${project.prompt} ${project.goal} ${project.scope} ${project.context}`.toLowerCase();
};

const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  fieldName: string
): number => {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`invalid_${fieldName}`);
  }

  return parsed;
};

const parseCustomProfiles = (raw: string | undefined): SkillProfile[] => {
  if (!raw || raw.trim().length === 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("invalid_skill_registry_json");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("invalid_skill_registry_json");
  }

  return parsed.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(`invalid_skill_registry_item_${index}`);
    }

    const item = row as Record<string, unknown>;
    const id = item.id;
    const displayName = item.displayName;
    const instructions = item.instructions;
    const searchKeywords = item.searchKeywords;
    const intentKeywords = item.intentKeywords;

    if (typeof id !== "string" || id.trim().length === 0) {
      throw new Error(`invalid_skill_registry_item_id_${index}`);
    }
    if (typeof displayName !== "string" || displayName.trim().length === 0) {
      throw new Error(`invalid_skill_registry_item_display_name_${index}`);
    }
    if (
      !Array.isArray(instructions) ||
      instructions.some((rowItem) => typeof rowItem !== "string" || rowItem.trim().length === 0)
    ) {
      throw new Error(`invalid_skill_registry_item_instructions_${index}`);
    }
    if (
      !Array.isArray(searchKeywords) ||
      searchKeywords.some((rowItem) => typeof rowItem !== "string" || rowItem.trim().length === 0)
    ) {
      throw new Error(`invalid_skill_registry_item_search_keywords_${index}`);
    }
    if (
      !Array.isArray(intentKeywords) ||
      intentKeywords.some((rowItem) => typeof rowItem !== "string" || rowItem.trim().length === 0)
    ) {
      throw new Error(`invalid_skill_registry_item_intent_keywords_${index}`);
    }

    const output: SkillProfile = {
      id: id.trim(),
      displayName: displayName.trim(),
      instructions: instructions.map((rowItem) => String(rowItem).trim()),
      searchKeywords: searchKeywords.map((rowItem) => String(rowItem).trim()),
      intentKeywords: intentKeywords.map((rowItem) => String(rowItem).trim())
    };

    if (typeof item.priority === "number" && item.priority > 0) {
      output.priority = Math.floor(item.priority);
    }

    return output;
  });
};

const mergeProfiles = (customProfiles: SkillProfile[]): SkillProfile[] => {
  const map = new Map<string, SkillProfile>();

  for (const profile of BUILTIN_SKILL_PROFILES) {
    map.set(profile.id, profile);
  }

  for (const profile of customProfiles) {
    map.set(profile.id, profile);
  }

  return [...map.values()];
};

const scoreProfile = (profile: SkillProfile, text: string): number => {
  const keywordScore = profile.intentKeywords.reduce((score, keyword) => {
    return text.includes(keyword.toLowerCase()) ? score + 1 : score;
  }, 0);

  return keywordScore + (profile.priority ?? 0);
};

export const resolveSkillManagerConfigFromEnv = (): SkillManagerConfig => {
  const overrideSkillId = parseSkillOverride(process.env.AGENT_SKILL?.trim());
  const config: SkillManagerConfig = {
    autoMinScore: parsePositiveInt(process.env.SKILL_AUTO_MIN_SCORE?.trim(), 2, "skill_auto_min_score"),
    customProfiles: parseCustomProfiles(process.env.SKILL_REGISTRY_JSON?.trim())
  };

  if (overrideSkillId !== undefined) {
    config.overrideSkillId = overrideSkillId;
  }

  return config;
};

export interface SkillManager {
  listProfiles(): SkillProfile[];
  selectProfile(input: SkillSelectionInput): SkillProfile;
}

export const createSkillManager = (config: SkillManagerConfig): SkillManager => {
  const profiles = mergeProfiles(config.customProfiles);
  const profileMap = new Map<string, SkillProfile>(profiles.map((profile) => [profile.id, profile]));

  const fallbackProfile = profileMap.get("general") ?? profiles[0];
  if (!fallbackProfile) {
    throw new Error("invalid_skill_registry_empty");
  }

  return {
    listProfiles() {
      return profiles;
    },
    selectProfile(input: SkillSelectionInput): SkillProfile {
      if (config.overrideSkillId) {
        const overrideProfile = profileMap.get(config.overrideSkillId);
        if (!overrideProfile) {
          return fallbackProfile;
        }
        return overrideProfile;
      }

      const projectText = normalizeProjectText(input.project);
      const messageText = input.latestUserMessage?.toLowerCase() ?? "";
      const fullText = `${projectText} ${messageText}`;

      let bestProfile = fallbackProfile;
      let bestScore = Number.MIN_SAFE_INTEGER;

      for (const profile of profiles) {
        const score = scoreProfile(profile, fullText);
        if (score > bestScore) {
          bestScore = score;
          bestProfile = profile;
        }
      }

      if (bestScore < config.autoMinScore) {
        return fallbackProfile;
      }

      return bestProfile;
    }
  };
};

export const buildSkillInstructionBlock = (profile: SkillProfile): string => {
  return [`Skill profile: ${profile.displayName}`, ...profile.instructions].join("\n");
};

export const shouldSearchForSkill = (profile: SkillProfile, message: string): boolean => {
  const normalized = message.trim().toLowerCase();
  if (normalized.length < 4) {
    return false;
  }

  return containsAny(normalized, profile.searchKeywords.map((keyword) => keyword.toLowerCase()));
};
