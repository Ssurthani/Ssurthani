@EndUserText.label: 'Vendor invoice dispute'
@AccessControl.authorizationCheck: #NOT_REQUIRED
define root view entity ZI_IVD_Dispute
  as select from zivd_case
{
  key dispute_uuid          as DisputeUUID,
      supplier_id           as SupplierID,
      invoice_ref           as InvoiceRef,
      currency_code         as CurrencyCode,
      @Semantics.amount.currencyCode: 'CurrencyCode'
      invoice_amount        as InvoiceAmount,
      @Semantics.amount.currencyCode: 'CurrencyCode'
      disputed_amount       as DisputedAmount,
      reason                as Reason,
      case_status           as CaseStatus,
      @Semantics.user.createdBy: true
      created_by            as CreatedBy,
      @Semantics.systemDateTime.createdAt: true
      created_at            as CreatedAt,
      @Semantics.user.localInstanceLastChangedBy: true
      local_last_changed_by as LocalLastChangedBy,
      @Semantics.systemDateTime.localInstanceLastChangedAt: true
      local_last_changed_at as LocalLastChangedAt,
      @Semantics.systemDateTime.lastChangedAt: true
      last_changed_at       as LastChangedAt
}
