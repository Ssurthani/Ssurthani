@EndUserText.label: 'Invoice dispute worklist'
@AccessControl.authorizationCheck: #NOT_REQUIRED
@UI.headerInfo: {
  typeName: 'Invoice dispute', typeNamePlural: 'Invoice disputes',
  title: { type: #STANDARD, value: 'InvoiceRef' },
  description: { type: #STANDARD, value: 'SupplierID' }
}
@UI.presentationVariant: [{ sortOrder: [{ by: 'CreatedAt', direction: #DESC }] }]
@Search.searchable: true
define root view entity ZC_IVD_Dispute
  provider contract transactional_query
  as projection on ZI_IVD_Dispute
{
  @UI.facet: [
    { id: 'Case', position: 10, type: #IDENTIFICATION_REFERENCE, label: 'Claim details' },
    { id: 'Activity', position: 20, type: #FIELDGROUP_REFERENCE,
      targetQualifier: 'Activity', label: 'Activity' }
  ]
  @UI.hidden: true
  key DisputeUUID,

  @EndUserText.label: 'Invoice reference'
  @Search.defaultSearchElement: true
  @UI.lineItem: [{ position: 10, importance: #HIGH }]
  @UI.identification: [{ position: 10 }]
  @UI.selectionField: [{ position: 10 }]
  InvoiceRef,

  @EndUserText.label: 'Supplier'
  @Search.defaultSearchElement: true
  @UI.lineItem: [{ position: 20, importance: #HIGH }]
  @UI.identification: [{ position: 20 }]
  @UI.selectionField: [{ position: 20 }]
  SupplierID,

  @EndUserText.label: 'Invoice amount'
  @Semantics.amount.currencyCode: 'CurrencyCode'
  @UI.lineItem: [{ position: 30 }]
  @UI.identification: [{ position: 30 }]
  InvoiceAmount,

  @EndUserText.label: 'Disputed amount'
  @Semantics.amount.currencyCode: 'CurrencyCode'
  @UI.lineItem: [{ position: 40, importance: #HIGH }]
  @UI.identification: [{ position: 40 }]
  DisputedAmount,

  @EndUserText.label: 'Dispute reason'
  @UI.identification: [{ position: 50 }]
  @UI.lineItem: [{ position: 50, importance: #LOW }]
  Reason,

  @EndUserText.label: 'Status'
  @UI.selectionField: [{ position: 30 }]
  @UI.lineItem: [
    { position: 60, importance: #HIGH },
    { type: #FOR_ACTION, dataAction: 'SubmitForReview', label: 'Submit for review' },
    { type: #FOR_ACTION, dataAction: 'ApproveClaim', label: 'Approve' },
    { type: #FOR_ACTION, dataAction: 'RejectClaim', label: 'Reject' }
  ]
  @UI.identification: [
    { position: 60 },
    { type: #FOR_ACTION, dataAction: 'SubmitForReview', label: 'Submit for review' },
    { type: #FOR_ACTION, dataAction: 'ApproveClaim', label: 'Approve' },
    { type: #FOR_ACTION, dataAction: 'RejectClaim', label: 'Reject' }
  ]
  CaseStatus,

  @UI.hidden: true
  CurrencyCode,
  @EndUserText.label: 'Opened by'
  @UI.fieldGroup: [{ qualifier: 'Activity', position: 10 }]
  CreatedBy,
  @EndUserText.label: 'Opened at'
  @UI.fieldGroup: [{ qualifier: 'Activity', position: 20 }]
  CreatedAt,
  @EndUserText.label: 'Last change by'
  @UI.fieldGroup: [{ qualifier: 'Activity', position: 30 }]
  LocalLastChangedBy,
  @EndUserText.label: 'Last change at'
  @UI.fieldGroup: [{ qualifier: 'Activity', position: 40 }]
  LocalLastChangedAt,
  @UI.hidden: true
  LastChangedAt
}
