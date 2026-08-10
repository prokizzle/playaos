export interface DuesSummaryRow {
  year: number | null;
  duesType: string | null;
  displayName: string | null;
  tierPrice: string | null;
  memberCount: number | null;
  totalCollected: string | null;
  paymentCount: number | null;
}

export interface DuesTypeMember {
  userId: string;
  name: string;
  email: string | null;
  total: number;
}

export interface DuesTableMember {
  userId: string;
  name: string;
  email: string | null;
}

export interface PaidBaseMember extends DuesTableMember {
  hasPaidRvDues: boolean;
  rvType: string | null;
  totalPaid: number;
}

export interface DonorMember extends DuesTableMember {
  totalDonations: number;
}

export interface RvMember extends DuesTableMember {
  rvType: string | null;
}

export interface UnpaidRvMember extends DuesTableMember {
  rvAmperage: number | null;
}

export interface UnpaidBaseMember {
  user_id: string;
  name: string;
  email: string | null;
  member_status: string;
  total_paid: number;
  balance: number;
}
