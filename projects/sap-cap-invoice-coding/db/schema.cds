namespace ledger;

type PostingKey : String(12);

entity Combinations {
  key company      : String(4);
  key category     : String(32);
  key glAccount    : PostingKey;
  key costCenter   : PostingKey;
  key profitCenter : PostingKey;
  label            : String(80) not null;
  enabled          : Boolean default true;
}

entity Postings {
  key ID           : String(12);
  company          : String(4) not null;
  supplier         : String(40) not null;
  category         : String(32) not null;
  glAccount        : PostingKey not null;
  costCenter       : PostingKey not null;
  profitCenter     : PostingKey not null;
  approved         : Boolean default false;
}
