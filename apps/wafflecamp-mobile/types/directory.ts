import type { SocialMedia } from './member';

export interface DirectoryMember {
  id: string;
  name?: string;
  playaName?: string;
  email?: string;
  profilePhotoUrl?: string;
  yearJoined?: number;
  yearsAttended?: number[];
  isAttendingThisYear?: boolean;
  role?: string;
  status?: string;
  shelterName?: string;
  homeCity?: string;
  bio?: string;
  socialMedia?: SocialMedia;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string;
  is747Alumni?: boolean;
  arrivalDate?: string;
  departureDate?: string;
}

export interface DirectoryResponse {
  members: DirectoryMember[];
  total: number;
  limit: number;
  offset: number;
}
