# Set up the project in ABAP Development Tools

Use an isolated SAP BTP ABAP environment with RAP draft support, an ABAP Cloud development package and a current version of Eclipse with ABAP Development Tools (ADT). The examples use only customer-namespace objects. Check that the names below are free in your system.

These are source files for creating native ADT objects by hand. The repository does not contain the system-generated metadata for a direct abapGit import. Keep the declared names in the source or rename every reference consistently.

## 1. Create the data model and rules

In your package, create these objects in order. Copy each entire source into the matching editor. Check and activate each object.

| ADT object | Name | Source |
| --- | --- | --- |
| Database Table | `ZIVD_CASE` | [Active table](../src/zivd_case.tabl.asddl) |
| Data Definition | `ZI_IVD_DISPUTE` | [Root view entity](../src/zi_ivd_dispute.ddls.asddls) |
| ABAP Class | `ZCL_IVD_RULES` | [Class source](../src/zcl_ivd_rules.clas.abap) |
| Test Classes tab of that class | `LTC_IVD_RULES` | [ABAP Unit suite](../src/zcl_ivd_rules.clas.testclasses.abap) |

Run ABAP Unit on the rule class before wiring the service. Three test methods cover valid amounts, invalid amounts and transitions.

## 2. Build the managed business object

1. Create a managed Behavior Definition on the root view. Replace the generated definition with [the interface behavior](../src/zi_ivd_dispute.bdef.asbdef). Save it.
2. Use the ADT quick fix on `zivd_draft` to generate the draft database table. Let ADT supply the draft administrative include for your release. Activate the generated table.
3. Use the quick fix on `zbp_i_ivd_dispute` to create the behavior implementation. The global class should match [the behavior pool shell](../src/zbp_i_ivd_dispute.clas.abap). Replace the generated local handler in the **Local Types** tab with [the handler source](../src/zbp_i_ivd_dispute.clas.locals_imp.abap). Keep a single definition of the handler.
4. Activate the behavior definition and behavior pool together. Address any syntax or release-specific diagnostics in ADT before continuing. If the persistence structure changes later, regenerate the draft table with the quick fix.

## 3. Expose a Fiori elements preview

1. Create a Data Definition named `ZC_IVD_DISPUTE` from [the projection](../src/zc_ivd_dispute.ddls.asddls) and activate it.
2. Create and activate a projection Behavior Definition for the same entity using [the projection behavior](../src/zc_ivd_dispute.bdef.asbdef).
3. Create and activate Service Definition `ZUI_IVD_DISPUTES` using [the service source](../src/zui_ivd_disputes.srvd.srvdsrv).
4. Create Service Binding `ZUI_IVD_DISPUTES_O4` for this definition. Choose **OData V4 – UI**. Activate it and publish the local service in your private development system.
5. Select **Disputes** and open **Preview**. Click **Go**. A new system will have no active rows. Use [the demo cases](demo.md) to populate it.

The service binding and draft table are generated in your tenant. This repository contains neither credentials nor a remote service URL. Keep the demo binding private and unpublish it when finished.

## SAP references

- [SAP Developer Center · Generate a RAP Business Service](https://developers.sap.com/tutorials/abap-environment-rap-generator/)
- [SAP Developer Center · Dynamic Feature Control](https://developers.sap.com/tutorials/abap-environment-rap100-dynamic-feature-control)
- [SAP Help · RAP draft actions](https://help.sap.com/docs/ABAP_Cloud/abap-cloud-docs_abap-keyword-documentation_abap-for-cloud-development/ABENBDL_DRAFT_ACTION.html)
