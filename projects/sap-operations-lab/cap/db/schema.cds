namespace review;

aspect CaseFields {
  key id          : String(72) @title: 'Case';
      title       : String(256) @title: 'Investigation';
      status      : String(16) @title: 'Result';
      criticality : Integer @UI.Hidden;
      summary     : LargeString @title: 'Finding' @UI.MultiLineText;
      owner       : String(256) @title: 'Responsible team';
      nextAction  : LargeString @title: 'Next action' @UI.MultiLineText;
      fingerprint : String(160) @title: 'Snapshot fingerprint';
}

aspect EvidenceFields {
  key caseId : String(72) @title: 'Case';
  key id     : String(256) @title: 'Reference';
      label  : String(256) @title: 'Check';
      detail : LargeString @title: 'Evidence' @UI.MultiLineText;
}

// Independent physical tables also isolate direct reads of nested records.
entity Batches : CaseFields {
  evidence : Association to many BatchEvidence on evidence.caseId = id;
}
entity BatchEvidence : EvidenceFields {}
entity Shifts : CaseFields {
  evidence : Association to many ShiftEvidence on evidence.caseId = id;
}
entity ShiftEvidence : EvidenceFields {}
