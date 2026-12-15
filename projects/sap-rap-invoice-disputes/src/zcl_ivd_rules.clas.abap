CLASS zcl_ivd_rules DEFINITION PUBLIC FINAL CREATE PRIVATE.
  PUBLIC SECTION.
    TYPES ty_status TYPE c LENGTH 10.
    TYPES ty_amount TYPE p LENGTH 8 DECIMALS 2.
    CONSTANTS:
      opened   TYPE ty_status VALUE 'OPEN',
      review   TYPE ty_status VALUE 'REVIEW',
      approved TYPE ty_status VALUE 'APPROVED',
      rejected TYPE ty_status VALUE 'REJECTED'.

    CLASS-METHODS can_move
      IMPORTING current TYPE ty_status
                target  TYPE ty_status
      RETURNING VALUE(allowed) TYPE abap_bool.

    CLASS-METHODS check_amounts
      IMPORTING invoice TYPE ty_amount
                claim   TYPE ty_amount
      RETURNING VALUE(problem) TYPE string.
ENDCLASS.

CLASS zcl_ivd_rules IMPLEMENTATION.
  METHOD can_move.
    allowed = xsdbool(
      ( current = opened AND target = review ) OR
      ( current = review AND ( target = approved OR target = rejected ) ) ).
  ENDMETHOD.

  METHOD check_amounts.
    IF invoice <= 0.
      problem = 'Invoice amount must be greater than zero.'.
    ELSEIF claim <= 0.
      problem = 'Enter a disputed amount greater than zero.'.
    ELSEIF claim > invoice.
      problem = 'Disputed amount cannot exceed the invoice amount.'.
    ENDIF.
  ENDMETHOD.
ENDCLASS.
