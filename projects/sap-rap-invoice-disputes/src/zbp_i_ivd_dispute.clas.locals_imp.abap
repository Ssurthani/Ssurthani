CLASS lhc_dispute DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    TYPES tt_keys TYPE TABLE FOR READ IMPORT zi_ivd_dispute.
    TYPES tt_cases TYPE TABLE FOR READ RESULT zi_ivd_dispute.
    TYPES ty_failed TYPE RESPONSE FOR FAILED EARLY zi_ivd_dispute.
    TYPES ty_reported TYPE RESPONSE FOR REPORTED EARLY zi_ivd_dispute.

    METHODS get_global_authorizations FOR GLOBAL AUTHORIZATION
      IMPORTING REQUEST requested_authorizations FOR Dispute RESULT result.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Dispute RESULT result.
    METHODS initCase FOR DETERMINE ON MODIFY
      IMPORTING keys FOR Dispute~initCase.
    METHODS checkCase FOR VALIDATE ON SAVE
      IMPORTING keys FOR Dispute~checkCase.
    METHODS SubmitForReview FOR MODIFY
      IMPORTING keys FOR ACTION Dispute~SubmitForReview RESULT result.
    METHODS ApproveClaim FOR MODIFY
      IMPORTING keys FOR ACTION Dispute~ApproveClaim RESULT result.
    METHODS RejectClaim FOR MODIFY
      IMPORTING keys FOR ACTION Dispute~RejectClaim RESULT result.

    METHODS change_status
      IMPORTING read_keys TYPE tt_keys
                target    TYPE zcl_ivd_rules=>ty_status
      CHANGING  changed   TYPE tt_cases
                failures  TYPE ty_failed
                messages  TYPE ty_reported.
ENDCLASS.

CLASS lhc_dispute IMPLEMENTATION.
  METHOD get_global_authorizations.
    " Single-user sandbox only. Restrict service access to the developer.
    result-%create = if_abap_behv=>auth-allowed.
    result-%update = if_abap_behv=>auth-allowed.
    result-%action-Edit = if_abap_behv=>auth-allowed.
    result-%action-SubmitForReview = if_abap_behv=>auth-allowed.
    result-%action-ApproveClaim = if_abap_behv=>auth-allowed.
    result-%action-RejectClaim = if_abap_behv=>auth-allowed.
  ENDMETHOD.

  METHOD initCase.
    " Draft activation may run create determinations again.
    READ ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute FIELDS ( CaseStatus CurrencyCode )
      WITH CORRESPONDING #( keys ) RESULT DATA(rows).
    MODIFY ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute UPDATE FIELDS ( CaseStatus CurrencyCode )
      WITH VALUE #( FOR row IN rows WHERE ( CaseStatus IS INITIAL )
        ( %tky = row-%tky CaseStatus = zcl_ivd_rules=>opened CurrencyCode = 'USD' ) )
      REPORTED DATA(init_messages).
    APPEND LINES OF init_messages-dispute TO reported-dispute.
  ENDMETHOD.

  METHOD checkCase.
    READ ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute FIELDS ( SupplierID InvoiceRef InvoiceAmount DisputedAmount Reason )
      WITH CORRESPONDING #( keys ) RESULT DATA(rows).

    LOOP AT rows INTO DATA(row).
      " Invalidate earlier draft messages, including after a correction.
      APPEND VALUE #( %tky = row-%tky %state_area = 'CASE_INPUT' ) TO reported-dispute.
      DATA(problem) = zcl_ivd_rules=>check_amounts(
        invoice = row-InvoiceAmount claim = row-DisputedAmount ).
      DATA(missing) = xsdbool( row-SupplierID IS INITIAL OR row-InvoiceRef IS INITIAL
                               OR row-Reason IS INITIAL ).
      IF missing = abap_false AND problem IS INITIAL.
        CONTINUE.
      ENDIF.
      APPEND VALUE #( %tky = row-%tky ) TO failed-dispute.
      IF missing = abap_true.
        APPEND VALUE #(
          %tky = row-%tky %state_area = 'CASE_INPUT'
          %element-SupplierID = COND #( WHEN row-SupplierID IS INITIAL THEN if_abap_behv=>mk-on )
          %element-InvoiceRef = COND #( WHEN row-InvoiceRef IS INITIAL THEN if_abap_behv=>mk-on )
          %element-Reason     = COND #( WHEN row-Reason IS INITIAL THEN if_abap_behv=>mk-on )
          %msg = new_message_with_text(
            severity = if_abap_behv_message=>severity-error
            text = 'Supply a supplier ID, invoice reference and reason.' ) )
          TO reported-dispute.
      ENDIF.
      IF problem IS NOT INITIAL.
        APPEND VALUE #(
          %tky = row-%tky %state_area = 'CASE_INPUT'
          %element-InvoiceAmount = if_abap_behv=>mk-on
          %element-DisputedAmount = if_abap_behv=>mk-on
          %msg = new_message_with_text(
            severity = if_abap_behv_message=>severity-error text = problem ) )
          TO reported-dispute.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.

  METHOD get_instance_features.
    READ ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute FIELDS ( CaseStatus )
      WITH CORRESPONDING #( keys ) RESULT DATA(rows) FAILED failed.
    LOOP AT rows INTO DATA(row).
      DATA(editable) = COND #( WHEN row-CaseStatus = zcl_ivd_rules=>opened
        THEN if_abap_behv=>fc-o-enabled ELSE if_abap_behv=>fc-o-disabled ).
      DATA(active) = xsdbool( row-%is_draft = if_abap_behv=>mk-off ).
      APPEND VALUE #(
        %tky = row-%tky
        %features-%update = editable
        %action-Edit = editable
        %action-SubmitForReview = COND #(
          WHEN active = abap_true AND zcl_ivd_rules=>can_move(
            current = row-CaseStatus target = zcl_ivd_rules=>review )
          THEN if_abap_behv=>fc-o-enabled ELSE if_abap_behv=>fc-o-disabled )
        %action-ApproveClaim = COND #(
          WHEN active = abap_true AND zcl_ivd_rules=>can_move(
            current = row-CaseStatus target = zcl_ivd_rules=>approved )
          THEN if_abap_behv=>fc-o-enabled ELSE if_abap_behv=>fc-o-disabled )
        %action-RejectClaim = COND #(
          WHEN active = abap_true AND zcl_ivd_rules=>can_move(
            current = row-CaseStatus target = zcl_ivd_rules=>rejected )
          THEN if_abap_behv=>fc-o-enabled ELSE if_abap_behv=>fc-o-disabled ) )
        TO result.
    ENDLOOP.
  ENDMETHOD.

  METHOD change_status.
    " Recheck current state on the server, independent of the UI button state.
    READ ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute FIELDS ( CaseStatus )
      WITH read_keys RESULT DATA(rows) FAILED DATA(unread).
    APPEND LINES OF unread-dispute TO failures-dispute.

    DATA updates TYPE TABLE FOR UPDATE zi_ivd_dispute.
    LOOP AT rows INTO DATA(row).
      IF row-%is_draft = if_abap_behv=>mk-on OR
         zcl_ivd_rules=>can_move( current = row-CaseStatus target = target ) = abap_false.
        APPEND VALUE #( %tky = row-%tky %fail-cause = if_abap_behv=>cause-unspecific )
          TO failures-dispute.
        APPEND VALUE #(
          %tky = row-%tky
          %msg = new_message_with_text(
            severity = if_abap_behv_message=>severity-error
            text = |Cannot move this dispute from { row-CaseStatus } to { target }. Check the saved status.| ) )
          TO messages-dispute.
        CONTINUE.
      ENDIF.
      APPEND VALUE #( %tky = row-%tky CaseStatus = target ) TO updates.
    ENDLOOP.
    IF updates IS INITIAL.
      RETURN.
    ENDIF.

    MODIFY ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute UPDATE FIELDS ( CaseStatus ) WITH updates
      FAILED DATA(not_saved) REPORTED DATA(update_messages).
    APPEND LINES OF not_saved-dispute TO failures-dispute.
    APPEND LINES OF update_messages-dispute TO messages-dispute.

    LOOP AT not_saved-dispute INTO DATA(refused).
      DELETE updates WHERE DisputeUUID = refused-DisputeUUID.
    ENDLOOP.
    READ ENTITIES OF zi_ivd_dispute IN LOCAL MODE
      ENTITY Dispute ALL FIELDS WITH CORRESPONDING #( updates )
      RESULT changed FAILED DATA(missing_after).
    APPEND LINES OF missing_after-dispute TO failures-dispute.
  ENDMETHOD.

  METHOD SubmitForReview.
    DATA updated TYPE tt_cases.
    change_status( EXPORTING read_keys = CORRESPONDING #( keys ) target = zcl_ivd_rules=>review
                   CHANGING changed = updated failures = failed messages = reported ).
    result = VALUE #( FOR row IN updated ( %tky = row-%tky %param = row ) ).
  ENDMETHOD.

  METHOD ApproveClaim.
    DATA updated TYPE tt_cases.
    change_status( EXPORTING read_keys = CORRESPONDING #( keys ) target = zcl_ivd_rules=>approved
                   CHANGING changed = updated failures = failed messages = reported ).
    result = VALUE #( FOR row IN updated ( %tky = row-%tky %param = row ) ).
  ENDMETHOD.

  METHOD RejectClaim.
    DATA updated TYPE tt_cases.
    change_status( EXPORTING read_keys = CORRESPONDING #( keys ) target = zcl_ivd_rules=>rejected
                   CHANGING changed = updated failures = failed messages = reported ).
    result = VALUE #( FOR row IN updated ( %tky = row-%tky %param = row ) ).
  ENDMETHOD.
ENDCLASS.
