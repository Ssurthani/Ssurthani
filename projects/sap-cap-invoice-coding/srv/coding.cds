using { ledger } from '../db/schema';

@path: 'coding'
service CodingService {
  @readonly entity Combinations as projection on ledger.Combinations;
  @readonly entity Postings as projection on ledger.Postings;

  type Recommendation {
    decision     : String;
    reason       : String;
    glAccount    : String;
    costCenter   : String;
    profitCenter : String;
    label        : String;
    matching     : Integer;
    eligible     : Integer;
    excluded     : Integer;
    evidence     : String;
    explanation  : String;
    source       : String;
  }

  action recommend(company: String(4), supplier: String(40), category: String(32),
                   amount: Decimal(12,2)) returns Recommendation;
}
