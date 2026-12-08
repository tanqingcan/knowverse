export type ClassMembership = {
  id: string; name: string; joinCode: string; members: number;
  sharePlanet: boolean; shareStages: boolean; openToPartner: boolean;
};

export type PartnerMatch = {
  userId: string; displayName: string; score: number; mutual: boolean; why: string;
  topicId: string; topicName: string;
};

export type ContributionKind = "explanation" | "question" | "review";
export type StudyGroup = {
  id: string; title: string; conceptId: string; conceptName: string; status: "open" | "closed";
  creatorId: string; creator: string; isCreator: boolean; joined: boolean;
  capacity: number; memberCount: number; resultCardId: string | null;
  contributions: { id: string; kind: ContributionKind; displayName: string; content: string; at: string }[];
};

export type ClassCard = {
  cardId: string; versionId: string; versionNo: number; title: string; body: string;
  author: string; conceptName: string; publishedAt: string | Date;
};
import type { StageKey } from "./flora";


export type ClassPlanet = {
  userId: string; displayName: string; isMe: boolean; planetName: string;
  natalSpecies: string | null; natalColor: string | null;
  plants: { id: string; conceptName: string; stage: StageKey }[] | null;
};
export type ClassGalaxy = {
  class: { id: string; name: string; joinCode: string };
  planets: ClassPlanet[]; hiddenCount: number;
};
