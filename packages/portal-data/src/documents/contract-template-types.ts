export interface ContractSection {
  readonly id: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly sortOrder: number;
}

export interface LetterheadConfig {
  readonly campName: string;
  readonly legalEntity: string;
  readonly logoUrl: string | null;
  readonly addressLines: string[];
  readonly footerText: string | null;
}
