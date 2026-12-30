/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as admin from "../admin.js";
import type * as admin_audit from "../admin_audit.js";
import type * as autoPromote from "../autoPromote.js";
import type * as balanceAlertState from "../balanceAlertState.js";
import type * as billing from "../billing.js";
import type * as blocked_ips from "../blocked_ips.js";
import type * as brandfetch from "../brandfetch.js";
import type * as cache_cleanup from "../cache_cleanup.js";
import type * as commerceInstances from "../commerceInstances.js";
import type * as conversionFunnel from "../conversionFunnel.js";
import type * as conversionRetention from "../conversionRetention.js";
import type * as crons from "../crons.js";
import type * as customLanguages from "../customLanguages.js";
import type * as dead_letter_queue from "../dead_letter_queue.js";
import type * as dismissedBanners from "../dismissedBanners.js";
import type * as engineFeedback from "../engineFeedback.js";
import type * as engineFeedbackWorker from "../engineFeedbackWorker.js";
import type * as env_wipe from "../env_wipe.js";
import type * as exportRenderCache from "../exportRenderCache.js";
import type * as export_artifacts from "../export_artifacts.js";
import type * as featureFlags from "../featureFlags.js";
import type * as flywheel from "../flywheel.js";
import type * as gallery_preview_images from "../gallery_preview_images.js";
import type * as gallery_stats from "../gallery_stats.js";
import type * as gateway_balance from "../gateway_balance.js";
import type * as generated_globalSynthesisProvenance from "../generated/globalSynthesisProvenance.js";
import type * as generatedAppData from "../generatedAppData.js";
import type * as generationConfig from "../generationConfig.js";
import type * as github from "../github.js";
import type * as http from "../http.js";
import type * as keyHealth from "../keyHealth.js";
import type * as lakebed from "../lakebed.js";
import type * as lakebed_deploy from "../lakebed_deploy.js";
import type * as launchChecklist from "../launchChecklist.js";
import type * as launchControl from "../launchControl.js";
import type * as lib_acquisition_attribution from "../lib/acquisition_attribution.js";
import type * as lib_admin_audit_helpers from "../lib/admin_audit_helpers.js";
import type * as lib_admin_maintenance_helpers from "../lib/admin_maintenance_helpers.js";
import type * as lib_ai_refinement_entitlement from "../lib/ai_refinement_entitlement.js";
import type * as lib_billing_billing_constants from "../lib/billing/billing_constants.js";
import type * as lib_billing_billing_generation_quota from "../lib/billing/billing_generation_quota.js";
import type * as lib_billing_billing_quota_accounting from "../lib/billing/billing_quota_accounting.js";
import type * as lib_billing_pro_price_book from "../lib/billing/pro_price_book.js";
import type * as lib_cache_ttl from "../lib/cache_ttl.js";
import type * as lib_commerce_commerce_access_helpers from "../lib/commerce/commerce_access_helpers.js";
import type * as lib_commerce_commerce_entitlement from "../lib/commerce/commerce_entitlement.js";
import type * as lib_commerce_commerce_instance_helpers from "../lib/commerce/commerce_instance_helpers.js";
import type * as lib_commerce_commerce_lifecycle_helpers from "../lib/commerce/commerce_lifecycle_helpers.js";
import type * as lib_commerce_commerce_operation_helpers from "../lib/commerce/commerce_operation_helpers.js";
import type * as lib_dead_letter_helpers from "../lib/dead_letter_helpers.js";
import type * as lib_deployment_badge_helpers from "../lib/deployment_badge_helpers.js";
import type * as lib_dub_outbox from "../lib/dub_outbox.js";
import type * as lib_edit_helpers from "../lib/edit_helpers.js";
import type * as lib_edited_preview_artifact_fields from "../lib/edited_preview_artifact_fields.js";
import type * as lib_export_export_artifact_build from "../lib/export/export_artifact_build.js";
import type * as lib_export_export_artifact_records from "../lib/export/export_artifact_records.js";
import type * as lib_export_export_entitlement from "../lib/export/export_entitlement.js";
import type * as lib_export_export_entitlement_decision from "../lib/export/export_entitlement_decision.js";
import type * as lib_export_export_generator_revision from "../lib/export/export_generator_revision.js";
import type * as lib_export_export_paths from "../lib/export/export_paths.js";
import type * as lib_export_export_paywall from "../lib/export/export_paywall.js";
import type * as lib_export_export_progress_stages from "../lib/export/export_progress_stages.js";
import type * as lib_export_export_session_actions from "../lib/export/export_session_actions.js";
import type * as lib_export_export_site_pages from "../lib/export/export_site_pages.js";
import type * as lib_export_export_source from "../lib/export/export_source.js";
import type * as lib_export_export_types from "../lib/export/export_types.js";
import type * as lib_feature_flags from "../lib/feature_flags.js";
import type * as lib_flagRegistry from "../lib/flagRegistry.js";
import type * as lib_flywheel_helpers from "../lib/flywheel_helpers.js";
import type * as lib_gallery_helpers from "../lib/gallery_helpers.js";
import type * as lib_gateway_balance_shared from "../lib/gateway_balance_shared.js";
import type * as lib_logger from "../lib/logger.js";
import type * as lib_metricool_auth_helpers from "../lib/metricool_auth_helpers.js";
import type * as lib_moderation_content_moderation_classifier from "../lib/moderation/content_moderation_classifier.js";
import type * as lib_moderation_content_moderation_fingerprint from "../lib/moderation/content_moderation_fingerprint.js";
import type * as lib_moderation_content_moderation_policy from "../lib/moderation/content_moderation_policy.js";
import type * as lib_openrouterKeys from "../lib/openrouterKeys.js";
import type * as lib_openrouter_balance_shared from "../lib/openrouter_balance_shared.js";
import type * as lib_preview_html_safety from "../lib/preview_html_safety.js";
import type * as lib_prod_cleanup_helpers from "../lib/prod_cleanup_helpers.js";
import type * as lib_referral_referral_helpers from "../lib/referral/referral_helpers.js";
import type * as lib_referral_referral_qualification from "../lib/referral/referral_qualification.js";
import type * as lib_retry_helpers from "../lib/retry_helpers.js";
import type * as lib_server_secret from "../lib/server_secret.js";
import type * as lib_session_session_access_helpers from "../lib/session/session_access_helpers.js";
import type * as lib_session_session_ai_module_helpers from "../lib/session/session_ai_module_helpers.js";
import type * as lib_session_session_api_response_helpers from "../lib/session/session_api_response_helpers.js";
import type * as lib_session_session_artifact_helpers from "../lib/session/session_artifact_helpers.js";
import type * as lib_session_session_clone_helpers from "../lib/session/session_clone_helpers.js";
import type * as lib_session_session_commerce_helpers from "../lib/session/session_commerce_helpers.js";
import type * as lib_session_session_creation_helpers from "../lib/session/session_creation_helpers.js";
import type * as lib_session_session_delete_helpers from "../lib/session/session_delete_helpers.js";
import type * as lib_session_session_deployment_helpers from "../lib/session/session_deployment_helpers.js";
import type * as lib_session_session_edit_helpers from "../lib/session/session_edit_helpers.js";
import type * as lib_session_session_edit_mutation_helpers from "../lib/session/session_edit_mutation_helpers.js";
import type * as lib_session_session_event_redaction from "../lib/session/session_event_redaction.js";
import type * as lib_session_session_event_stream_helpers from "../lib/session/session_event_stream_helpers.js";
import type * as lib_session_session_export_helpers from "../lib/session/session_export_helpers.js";
import type * as lib_session_session_fork_helpers from "../lib/session/session_fork_helpers.js";
import type * as lib_session_session_gallery_helpers from "../lib/session/session_gallery_helpers.js";
import type * as lib_session_session_generation_action_helpers from "../lib/session/session_generation_action_helpers.js";
import type * as lib_session_session_generation_progress_helpers from "../lib/session/session_generation_progress_helpers.js";
import type * as lib_session_session_generation_state_helpers from "../lib/session/session_generation_state_helpers.js";
import type * as lib_session_session_generation_view_helpers from "../lib/session/session_generation_view_helpers.js";
import type * as lib_session_session_inline_edit_batch_helpers from "../lib/session/session_inline_edit_batch_helpers.js";
import type * as lib_session_session_internal_references from "../lib/session/session_internal_references.js";
import type * as lib_session_session_operational_notifications from "../lib/session/session_operational_notifications.js";
import type * as lib_session_session_preview_history_helpers from "../lib/session/session_preview_history_helpers.js";
import type * as lib_session_session_preview_index_helpers from "../lib/session/session_preview_index_helpers.js";
import type * as lib_session_session_prompt_helpers from "../lib/session/session_prompt_helpers.js";
import type * as lib_session_session_public_preview_helpers from "../lib/session/session_public_preview_helpers.js";
import type * as lib_session_session_readiness_helpers from "../lib/session/session_readiness_helpers.js";
import type * as lib_session_session_section_edit_helpers from "../lib/session/session_section_edit_helpers.js";
import type * as lib_session_session_serialization_helpers from "../lib/session/session_serialization_helpers.js";
import type * as lib_session_session_site_page_edit_helpers from "../lib/session/session_site_page_edit_helpers.js";
import type * as lib_session_session_task_helpers from "../lib/session/session_task_helpers.js";
import type * as lib_session_session_translation_cache_helpers from "../lib/session/session_translation_cache_helpers.js";
import type * as lib_session_session_ttl_constants from "../lib/session/session_ttl_constants.js";
import type * as lib_session_session_usage_metrics_helpers from "../lib/session/session_usage_metrics_helpers.js";
import type * as lib_session_session_user_image_helpers from "../lib/session/session_user_image_helpers.js";
import type * as lib_session_session_validators from "../lib/session/session_validators.js";
import type * as lib_session_session_workspace_helpers from "../lib/session/session_workspace_helpers.js";
import type * as lib_session_site_navigation_helpers from "../lib/session/site_navigation_helpers.js";
import type * as lib_showcase_import_helpers from "../lib/showcase_import_helpers.js";
import type * as lib_site_css from "../lib/site_css.js";
import type * as lib_site_css_compile from "../lib/site_css_compile.js";
import type * as lib_site_css_schedule from "../lib/site_css_schedule.js";
import type * as lib_slack_notifications_shared from "../lib/slack_notifications_shared.js";
import type * as lib_source_hash from "../lib/source_hash.js";
import type * as lib_tailwind_v3_preflight from "../lib/tailwind_v3_preflight.js";
import type * as lib_timingSafeEqual from "../lib/timingSafeEqual.js";
import type * as lib_translation_entitlement_helpers from "../lib/translation_entitlement_helpers.js";
import type * as lib_whop_affiliate from "../lib/whop_affiliate.js";
import type * as linkforty from "../linkforty.js";
import type * as maintenance from "../maintenance.js";
import type * as metricoolAuth from "../metricoolAuth.js";
import type * as model_pricing from "../model_pricing.js";
import type * as moderation from "../moderation.js";
import type * as moderation_retention from "../moderation_retention.js";
import type * as openrouter_balance from "../openrouter_balance.js";
import type * as partners from "../partners.js";
import type * as partners_worker from "../partners_worker.js";
import type * as preview_documents from "../preview_documents.js";
import type * as prodCleanup from "../prodCleanup.js";
import type * as proofEvents from "../proofEvents.js";
import type * as quotaStatus from "../quotaStatus.js";
import type * as referrals from "../referrals.js";
import type * as schema_admin from "../schema/admin.js";
import type * as schema_billing from "../schema/billing.js";
import type * as schema_commerce from "../schema/commerce.js";
import type * as schema_engineFeedback from "../schema/engineFeedback.js";
import type * as schema_generation from "../schema/generation.js";
import type * as schema_github from "../schema/github.js";
import type * as schema_launch from "../schema/launch.js";
import type * as schema_media from "../schema/media.js";
import type * as schema_moderation from "../schema/moderation.js";
import type * as schema_telemetry from "../schema/telemetry.js";
import type * as schema_translation from "../schema/translation.js";
import type * as schema_unions from "../schema/unions.js";
import type * as sessions from "../sessions.js";
import type * as shareBonus from "../shareBonus.js";
import type * as showcaseTransfer from "../showcaseTransfer.js";
import type * as siteCss from "../siteCss.js";
import type * as siteCssCompiler from "../siteCssCompiler.js";
import type * as telemetry from "../telemetry.js";
import type * as translationCache from "../translationCache.js";
import type * as videoJobReconciler from "../videoJobReconciler.js";
import type * as viralBrief from "../viralBrief.js";
import type * as whop from "../whop.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  admin: typeof admin;
  admin_audit: typeof admin_audit;
  autoPromote: typeof autoPromote;
  balanceAlertState: typeof balanceAlertState;
  billing: typeof billing;
  blocked_ips: typeof blocked_ips;
  brandfetch: typeof brandfetch;
  cache_cleanup: typeof cache_cleanup;
  commerceInstances: typeof commerceInstances;
  conversionFunnel: typeof conversionFunnel;
  conversionRetention: typeof conversionRetention;
  crons: typeof crons;
  customLanguages: typeof customLanguages;
  dead_letter_queue: typeof dead_letter_queue;
  dismissedBanners: typeof dismissedBanners;
  engineFeedback: typeof engineFeedback;
  engineFeedbackWorker: typeof engineFeedbackWorker;
  env_wipe: typeof env_wipe;
  exportRenderCache: typeof exportRenderCache;
  export_artifacts: typeof export_artifacts;
  featureFlags: typeof featureFlags;
  flywheel: typeof flywheel;
  gallery_preview_images: typeof gallery_preview_images;
  gallery_stats: typeof gallery_stats;
  gateway_balance: typeof gateway_balance;
  "generated/globalSynthesisProvenance": typeof generated_globalSynthesisProvenance;
  generatedAppData: typeof generatedAppData;
  generationConfig: typeof generationConfig;
  github: typeof github;
  http: typeof http;
  keyHealth: typeof keyHealth;
  lakebed: typeof lakebed;
  lakebed_deploy: typeof lakebed_deploy;
  launchChecklist: typeof launchChecklist;
  launchControl: typeof launchControl;
  "lib/acquisition_attribution": typeof lib_acquisition_attribution;
  "lib/admin_audit_helpers": typeof lib_admin_audit_helpers;
  "lib/admin_maintenance_helpers": typeof lib_admin_maintenance_helpers;
  "lib/ai_refinement_entitlement": typeof lib_ai_refinement_entitlement;
  "lib/billing/billing_constants": typeof lib_billing_billing_constants;
  "lib/billing/billing_generation_quota": typeof lib_billing_billing_generation_quota;
  "lib/billing/billing_quota_accounting": typeof lib_billing_billing_quota_accounting;
  "lib/billing/pro_price_book": typeof lib_billing_pro_price_book;
  "lib/cache_ttl": typeof lib_cache_ttl;
  "lib/commerce/commerce_access_helpers": typeof lib_commerce_commerce_access_helpers;
  "lib/commerce/commerce_entitlement": typeof lib_commerce_commerce_entitlement;
  "lib/commerce/commerce_instance_helpers": typeof lib_commerce_commerce_instance_helpers;
  "lib/commerce/commerce_lifecycle_helpers": typeof lib_commerce_commerce_lifecycle_helpers;
  "lib/commerce/commerce_operation_helpers": typeof lib_commerce_commerce_operation_helpers;
  "lib/dead_letter_helpers": typeof lib_dead_letter_helpers;
  "lib/deployment_badge_helpers": typeof lib_deployment_badge_helpers;
  "lib/dub_outbox": typeof lib_dub_outbox;
  "lib/edit_helpers": typeof lib_edit_helpers;
  "lib/edited_preview_artifact_fields": typeof lib_edited_preview_artifact_fields;
  "lib/export/export_artifact_build": typeof lib_export_export_artifact_build;
  "lib/export/export_artifact_records": typeof lib_export_export_artifact_records;
  "lib/export/export_entitlement": typeof lib_export_export_entitlement;
  "lib/export/export_entitlement_decision": typeof lib_export_export_entitlement_decision;
  "lib/export/export_generator_revision": typeof lib_export_export_generator_revision;
  "lib/export/export_paths": typeof lib_export_export_paths;
  "lib/export/export_paywall": typeof lib_export_export_paywall;
  "lib/export/export_progress_stages": typeof lib_export_export_progress_stages;
  "lib/export/export_session_actions": typeof lib_export_export_session_actions;
  "lib/export/export_site_pages": typeof lib_export_export_site_pages;
  "lib/export/export_source": typeof lib_export_export_source;
  "lib/export/export_types": typeof lib_export_export_types;
  "lib/feature_flags": typeof lib_feature_flags;
  "lib/flagRegistry": typeof lib_flagRegistry;
  "lib/flywheel_helpers": typeof lib_flywheel_helpers;
  "lib/gallery_helpers": typeof lib_gallery_helpers;
  "lib/gateway_balance_shared": typeof lib_gateway_balance_shared;
  "lib/logger": typeof lib_logger;
  "lib/metricool_auth_helpers": typeof lib_metricool_auth_helpers;
  "lib/moderation/content_moderation_classifier": typeof lib_moderation_content_moderation_classifier;
  "lib/moderation/content_moderation_fingerprint": typeof lib_moderation_content_moderation_fingerprint;
  "lib/moderation/content_moderation_policy": typeof lib_moderation_content_moderation_policy;
  "lib/openrouterKeys": typeof lib_openrouterKeys;
  "lib/openrouter_balance_shared": typeof lib_openrouter_balance_shared;
  "lib/preview_html_safety": typeof lib_preview_html_safety;
  "lib/prod_cleanup_helpers": typeof lib_prod_cleanup_helpers;
  "lib/referral/referral_helpers": typeof lib_referral_referral_helpers;
  "lib/referral/referral_qualification": typeof lib_referral_referral_qualification;
  "lib/retry_helpers": typeof lib_retry_helpers;
  "lib/server_secret": typeof lib_server_secret;
  "lib/session/session_access_helpers": typeof lib_session_session_access_helpers;
  "lib/session/session_ai_module_helpers": typeof lib_session_session_ai_module_helpers;
  "lib/session/session_api_response_helpers": typeof lib_session_session_api_response_helpers;
  "lib/session/session_artifact_helpers": typeof lib_session_session_artifact_helpers;
  "lib/session/session_clone_helpers": typeof lib_session_session_clone_helpers;
  "lib/session/session_commerce_helpers": typeof lib_session_session_commerce_helpers;
  "lib/session/session_creation_helpers": typeof lib_session_session_creation_helpers;
  "lib/session/session_delete_helpers": typeof lib_session_session_delete_helpers;
  "lib/session/session_deployment_helpers": typeof lib_session_session_deployment_helpers;
  "lib/session/session_edit_helpers": typeof lib_session_session_edit_helpers;
  "lib/session/session_edit_mutation_helpers": typeof lib_session_session_edit_mutation_helpers;
  "lib/session/session_event_redaction": typeof lib_session_session_event_redaction;
  "lib/session/session_event_stream_helpers": typeof lib_session_session_event_stream_helpers;
  "lib/session/session_export_helpers": typeof lib_session_session_export_helpers;
  "lib/session/session_fork_helpers": typeof lib_session_session_fork_helpers;
  "lib/session/session_gallery_helpers": typeof lib_session_session_gallery_helpers;
  "lib/session/session_generation_action_helpers": typeof lib_session_session_generation_action_helpers;
  "lib/session/session_generation_progress_helpers": typeof lib_session_session_generation_progress_helpers;
  "lib/session/session_generation_state_helpers": typeof lib_session_session_generation_state_helpers;
  "lib/session/session_generation_view_helpers": typeof lib_session_session_generation_view_helpers;
  "lib/session/session_inline_edit_batch_helpers": typeof lib_session_session_inline_edit_batch_helpers;
  "lib/session/session_internal_references": typeof lib_session_session_internal_references;
  "lib/session/session_operational_notifications": typeof lib_session_session_operational_notifications;
  "lib/session/session_preview_history_helpers": typeof lib_session_session_preview_history_helpers;
  "lib/session/session_preview_index_helpers": typeof lib_session_session_preview_index_helpers;
  "lib/session/session_prompt_helpers": typeof lib_session_session_prompt_helpers;
  "lib/session/session_public_preview_helpers": typeof lib_session_session_public_preview_helpers;
  "lib/session/session_readiness_helpers": typeof lib_session_session_readiness_helpers;
  "lib/session/session_section_edit_helpers": typeof lib_session_session_section_edit_helpers;
  "lib/session/session_serialization_helpers": typeof lib_session_session_serialization_helpers;
  "lib/session/session_site_page_edit_helpers": typeof lib_session_session_site_page_edit_helpers;
  "lib/session/session_task_helpers": typeof lib_session_session_task_helpers;
  "lib/session/session_translation_cache_helpers": typeof lib_session_session_translation_cache_helpers;
  "lib/session/session_ttl_constants": typeof lib_session_session_ttl_constants;
  "lib/session/session_usage_metrics_helpers": typeof lib_session_session_usage_metrics_helpers;
  "lib/session/session_user_image_helpers": typeof lib_session_session_user_image_helpers;
  "lib/session/session_validators": typeof lib_session_session_validators;
  "lib/session/session_workspace_helpers": typeof lib_session_session_workspace_helpers;
  "lib/session/site_navigation_helpers": typeof lib_session_site_navigation_helpers;
  "lib/showcase_import_helpers": typeof lib_showcase_import_helpers;
  "lib/site_css": typeof lib_site_css;
  "lib/site_css_compile": typeof lib_site_css_compile;
  "lib/site_css_schedule": typeof lib_site_css_schedule;
  "lib/slack_notifications_shared": typeof lib_slack_notifications_shared;
  "lib/source_hash": typeof lib_source_hash;
  "lib/tailwind_v3_preflight": typeof lib_tailwind_v3_preflight;
  "lib/timingSafeEqual": typeof lib_timingSafeEqual;
  "lib/translation_entitlement_helpers": typeof lib_translation_entitlement_helpers;
  "lib/whop_affiliate": typeof lib_whop_affiliate;
  linkforty: typeof linkforty;
  maintenance: typeof maintenance;
  metricoolAuth: typeof metricoolAuth;
  model_pricing: typeof model_pricing;
  moderation: typeof moderation;
  moderation_retention: typeof moderation_retention;
  openrouter_balance: typeof openrouter_balance;
  partners: typeof partners;
  partners_worker: typeof partners_worker;
  preview_documents: typeof preview_documents;
  prodCleanup: typeof prodCleanup;
  proofEvents: typeof proofEvents;
  quotaStatus: typeof quotaStatus;
  referrals: typeof referrals;
  "schema/admin": typeof schema_admin;
  "schema/billing": typeof schema_billing;
  "schema/commerce": typeof schema_commerce;
  "schema/engineFeedback": typeof schema_engineFeedback;
  "schema/generation": typeof schema_generation;
  "schema/github": typeof schema_github;
  "schema/launch": typeof schema_launch;
  "schema/media": typeof schema_media;
  "schema/moderation": typeof schema_moderation;
  "schema/telemetry": typeof schema_telemetry;
  "schema/translation": typeof schema_translation;
  "schema/unions": typeof schema_unions;
  sessions: typeof sessions;
  shareBonus: typeof shareBonus;
  showcaseTransfer: typeof showcaseTransfer;
  siteCss: typeof siteCss;
  siteCssCompiler: typeof siteCssCompiler;
  telemetry: typeof telemetry;
  translationCache: typeof translationCache;
  videoJobReconciler: typeof videoJobReconciler;
  viralBrief: typeof viralBrief;
  whop: typeof whop;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  debouncer: import("@ikhrustalev/convex-debouncer/_generated/component.js").ComponentApi<"debouncer">;
};
