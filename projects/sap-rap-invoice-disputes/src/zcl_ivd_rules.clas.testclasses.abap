CLASS ltc_ivd_rules DEFINITION FINAL FOR TESTING
  DURATION SHORT RISK LEVEL HARMLESS.
  PRIVATE SECTION.
    METHODS accepts_valid_amounts FOR TESTING.
    METHODS blocks_invalid_amounts FOR TESTING.
    METHODS checks_all_transitions FOR TESTING.
ENDCLASS.

CLASS ltc_ivd_rules IMPLEMENTATION.
  METHOD accepts_valid_amounts.
    cl_abap_unit_assert=>assert_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 50000 claim = 5000 ) ).
    cl_abap_unit_assert=>assert_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 10 claim = 10 ) ).
    cl_abap_unit_assert=>assert_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 1 claim = CONV #( '0.01' ) ) ).
  ENDMETHOD.

  METHOD blocks_invalid_amounts.
    cl_abap_unit_assert=>assert_not_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 0 claim = 1 ) ).
    cl_abap_unit_assert=>assert_not_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 500 claim = 0 ) ).
    cl_abap_unit_assert=>assert_not_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 500 claim = -1 ) ).
    cl_abap_unit_assert=>assert_not_initial(
      act = zcl_ivd_rules=>check_amounts( invoice = 500 claim = CONV #( '500.01' ) ) ).
  ENDMETHOD.

  METHOD checks_all_transitions.
    TYPES states TYPE STANDARD TABLE OF zcl_ivd_rules=>ty_status WITH EMPTY KEY.
    DATA(known) = VALUE states( ( 'OPEN' ) ( 'REVIEW' ) ( 'APPROVED' )
                                ( 'REJECTED' ) ( 'UNKNOWN' ) ).
    DATA(expected) = VALUE string_table(
      ( `OPEN>REVIEW` ) ( `REVIEW>APPROVED` ) ( `REVIEW>REJECTED` ) ).
    LOOP AT known INTO DATA(previous).
      LOOP AT known INTO DATA(proposed).
        DATA(edge) = |{ previous }>{ proposed }|.
        cl_abap_unit_assert=>assert_equals(
          exp = xsdbool( line_exists( expected[ table_line = edge ] ) )
          act = zcl_ivd_rules=>can_move( current = previous target = proposed )
          msg = edge ).
      ENDLOOP.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
