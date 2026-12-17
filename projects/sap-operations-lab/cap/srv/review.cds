using { review } from '../db/schema';

@path: 'finance'
@requires: 'FinanceReviewer'
service FinanceReview {
  @readonly entity Cases as projection on review.Batches;
  @readonly entity Evidence as projection on review.BatchEvidence;
}

@path: 'maintenance'
@requires: 'MaintenanceReviewer'
service MaintenanceReview {
  @readonly entity Cases as projection on review.Shifts;
  @readonly entity Evidence as projection on review.ShiftEvidence;
}

annotate FinanceReview.Cases with @UI.HeaderInfo: {
  TypeName: 'Cutover batch', TypeNamePlural: 'Cutover batches',
  Title: { Value: id }, Description: { Value: title }
};
annotate MaintenanceReview.Cases with @UI.HeaderInfo: {
  TypeName: 'Maintenance shift', TypeNamePlural: 'Maintenance shifts',
  Title: { Value: id }, Description: { Value: title }
};

annotate review.CaseFields with @(
  UI.SelectionFields: [status, owner],
  UI.LineItem: [
    { Value: id, ![@UI.Importance]: #High },
    { Value: title, ![@UI.Importance]: #High },
    { Value: status, Criticality: criticality, ![@UI.Importance]: #High },
    { Value: owner }
  ],
  UI.FieldGroup #Assessment: { Data: [
    { Value: status, Criticality: criticality },
    { Value: summary },
    { Value: owner },
    { Value: nextAction },
    { Value: fingerprint }
  ] },
  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', ID: 'Assessment', Label: 'Assessment', Target: '@UI.FieldGroup#Assessment' },
    { $Type: 'UI.ReferenceFacet', ID: 'Evidence', Label: 'Supporting evidence', Target: 'evidence/@UI.LineItem' }
  ]
);
annotate review.EvidenceFields with @(
  UI.LineItem: [
    { Value: id },
    { Value: label, ![@UI.Importance]: #High },
    { Value: detail, ![@UI.Importance]: #High }
  ]
);
