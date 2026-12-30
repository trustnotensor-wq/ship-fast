import { hasUnsupportedControlChar } from '@/shared/control-chars'
export type LocalDraftField = {
  id: string
  label: string
  type: 'text' | 'email' | 'number' | 'date' | 'select' | 'textarea'
  required: boolean
  options?: string[]
}
export type LocalDraftPlan = {
  id: string
  storageKey: string
  heading: string
  description: string
  fields: LocalDraftField[]
  submitLabel: string
}
export type LocalDraftArtifact = {
  rootId: string
  storageKey: string
  markup: string
  css: string
  script: string
}
const fail = (path: string, message: string): never => {
  throw new Error(`Local draft: ${path} ${message}`)
}
const object = (
  value: unknown,
  path: string,
  keys: readonly string[],
): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail(path, 'must be an object')
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record))
    if (!keys.includes(key)) fail(`${path}.${key}`, 'is not supported')
  return record
}
// Text is data. Reject markup rather than promising a future renderer will sanitize it.
// Escaping on output remains mandatory, including ampersands and comparison characters.
const text = (value: unknown, path: string, maximum: number): string => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > maximum
  )
    return fail(path, `must be nonempty text of at most ${maximum} characters`)
  const normalized = value.trim()
  if (/<\/?[a-z][^>]*>|<!--|<!doctype|<\?/i.test(normalized))
    fail(path, 'must be plain text, not markup')
  if (hasUnsupportedControlChar(normalized))
    fail(path, 'contains unsupported control characters')
  return normalized
}
const id = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value))
    return fail(path, 'must be a simple ID of 1–64 characters')
  return value
}
const array = (
  value: unknown,
  path: string,
  minimum: number,
  maximum: number,
): unknown[] => {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum)
    return fail(path, `must contain ${minimum}–${maximum} entries`)
  return value
}
const unique = (values: readonly string[], path: string): void => {
  if (new Set(values).size !== values.length)
    fail(path, 'contains duplicate IDs or values')
}
const fieldType = (value: unknown, path: string): LocalDraftField['type'] => {
  if (
    value === 'text' ||
    value === 'email' ||
    value === 'number' ||
    value === 'date' ||
    value === 'select' ||
    value === 'textarea'
  )
    return value
  return fail(path, 'has an unsupported field type')
}
const parseField = (entry: unknown, path: string): LocalDraftField => {
  const field = object(entry, path, [
    'id',
    'label',
    'type',
    'required',
    'options',
  ])
  const type = fieldType(field.type, `${path}.type`)
  const required = field.required
  if (typeof required !== 'boolean')
    return fail(`${path}.required`, 'must be a boolean')
  const result: LocalDraftField = {
    id: id(field.id, `${path}.id`),
    label: text(field.label, `${path}.label`, 120),
    type,
    required,
  }
  if (type === 'select') {
    result.options = array(field.options, `${path}.options`, 1, 40).map(
      (option, optionIndex) =>
        text(option, `${path}.options[${optionIndex}]`, 120),
    )
    unique(result.options, `${path}.options`)
  } else if (Object.hasOwn(field, 'options'))
    fail(`${path}.options`, 'is allowed only for select fields')
  return result
}

const escape = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (value) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        value
      ]!,
  )
const json = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
export const parseLocalDraftPlan = (source: string): LocalDraftPlan => {
  if (typeof source !== 'string' || source.length > 32000)
    fail('source', 'must be JSON text of at most 32000 characters')
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return fail('source', 'must be valid JSON')
  }
  const value = object(raw, 'root', [
    'id',
    'storageKey',
    'heading',
    'description',
    'fields',
    'submitLabel',
  ])
  const fields = array(value.fields, 'fields', 1, 24).map((field, index) =>
    parseField(field, `fields[${index}]`),
  )
  unique(
    fields.map((field) => field.id),
    'fields',
  )
  if (
    typeof value.storageKey !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,159}$/.test(value.storageKey)
  )
    fail('storageKey', 'must be a stable simple key of 1–160 characters')
  return {
    id: id(value.id, 'id'),
    storageKey: value.storageKey as string,
    heading: text(value.heading, 'heading', 160),
    description: text(value.description, 'description', 1200),
    fields,
    submitLabel: text(value.submitLabel, 'submitLabel', 80),
  }
}
export const LOCAL_DRAFT_ENGLISH_MESSAGES = {
  selectPlaceholder: 'Select an option',
  localOnlyNote:
    'Drafts stay in this browser. This form does not send anything.',
  clearLabel: 'Clear draft',
  initial: 'Nothing has been sent.',
  required: 'Enter {label}.',
  invalidValue: 'Enter a valid {label}.',
  invalidNumber: 'Enter a valid number for {label}.',
  invalidField: 'Check {label}.',
  changed: 'Changes are not saved. Nothing has been sent.',
  validationFailed:
    'Review the highlighted fields. These changes have not been saved or sent.',
  saved:
    'Draft saved in this browser. Nothing has been sent. You can edit and save again.',
  saveFailed:
    'This browser could not save your draft. Keep this page open or copy your details. Nothing has been sent.',
  clearFailed:
    'This browser could not clear the saved draft. Your fields have been kept. Nothing has been sent.',
  cleared: 'Draft cleared from this browser. Nothing has been sent.',
  partiallyRestored:
    'Some saved values could not be restored. Review your fields. Nothing has been sent.',
  restored:
    'Saved draft restored. You can edit and save again. Nothing has been sent.',
  restoreFailed:
    'A saved draft could not be restored in this browser. Nothing has been sent.',
} as const
export type LocalDraftMessages = {
  [Key in keyof typeof LOCAL_DRAFT_ENGLISH_MESSAGES]: string
} & Pick<LocalDraftPlan, 'heading' | 'description' | 'submitLabel'>
export const localDraftSourceMessages = (
  plan: LocalDraftPlan,
): LocalDraftMessages => ({
  ...LOCAL_DRAFT_ENGLISH_MESSAGES,
  heading: plan.heading,
  description: plan.description,
  submitLabel: plan.submitLabel,
})
export const parseLocalDraftMessages = (value: unknown): LocalDraftMessages => {
  const keys = [
    ...Object.keys(LOCAL_DRAFT_ENGLISH_MESSAGES),
    'heading',
    'description',
    'submitLabel',
  ]
  const raw = object(value, 'messages', keys)
  const output: Record<string, string> = {}
  for (const key of keys)
    output[key] = text(
      raw[key],
      'messages.' + key,
      key === 'heading' ? 160 : key === 'submitLabel' ? 80 : 1200,
    )
  for (const key of [
    'required',
    'invalidValue',
    'invalidNumber',
    'invalidField',
  ])
    if (output[key].split('{label}').length !== 2)
      fail(
        'messages.' + key,
        'requires exactly one literal {label} placeholder',
      )
  return output as LocalDraftMessages
}
/** Owned markup only. Host inserts markup once and script after it; model scripts must not target this root. */
export const buildLocalDraftArtifact = (
  input: LocalDraftPlan,
  localizedMessages?: LocalDraftMessages,
): LocalDraftArtifact => {
  const plan = parseLocalDraftPlan(JSON.stringify(input))
  const messages = parseLocalDraftMessages(
    localizedMessages ?? localDraftSourceMessages(plan),
  )
  const rootId = `sf-draft-${plan.id}`
  const fields = plan.fields
    .map((field) => {
      const fieldId = `${rootId}-field-${field.id}`
      const common = `id="${fieldId}" name="${field.id}" aria-describedby="${fieldId}-error"${field.required ? ' required' : ''}`
      const control =
        field.type === 'textarea'
          ? `<textarea ${common} rows="5"></textarea>`
          : field.type === 'select'
            ? `<select ${common}><option value="">${escape(messages.selectPlaceholder)}</option>${field.options!.map((option) => `<option value="${escape(option)}">${escape(option)}</option>`).join('')}</select>`
            : `<input ${common} type="${field.type}"${field.type === 'number' ? ' step="any"' : ''}>`
      return `<div class="ld-field${field.type === 'textarea' ? ' ld-wide' : ''}"><label for="${fieldId}">${escape(field.label)}${field.required ? '<span aria-hidden="true"> *</span>' : ''}</label>${control}<p id="${fieldId}-error" class="ld-error" hidden></p></div>`
    })
    .join('')
  const markup = `<section id="${rootId}" class="ld-root" aria-labelledby="${rootId}-heading"><h2 id="${rootId}-heading">${escape(messages.heading)}</h2><p>${escape(messages.description)}</p><p class="ld-note">${escape(messages.localOnlyNote)}</p><form data-site-draft-form aria-labelledby="${rootId}-heading" novalidate><div class="ld-fields">${fields}</div><div class="ld-actions"><button type="submit">${escape(messages.submitLabel)}</button><button type="button" data-ld-clear>${escape(messages.clearLabel)}</button></div><p data-ld-status role="status" aria-live="polite" aria-atomic="true">${escape(messages.initial)}</p></form></section>`
  const css = `@layer sf-local-draft{#${rootId}{color:inherit;font:inherit;overflow-wrap:anywhere}#${rootId} *{box-sizing:border-box}#${rootId} .ld-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}#${rootId} .ld-wide{grid-column:1/-1}#${rootId} label{display:block;margin-bottom:8px}#${rootId} input,#${rootId} textarea,#${rootId} select{display:block;width:100%;min-width:0;min-height:44px;padding:12px;font:inherit;color:inherit;background:transparent;border:1px solid currentColor}#${rootId} textarea{resize:vertical}#${rootId} button{min-height:44px;padding:10px 18px;font:inherit;cursor:pointer}#${rootId} .ld-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}#${rootId} :focus-visible{outline:3px solid currentColor;outline-offset:3px}#${rootId} .ld-error{font-weight:600}#${rootId} [hidden]{display:none!important}@media(max-width:600px){#${rootId} .ld-fields{grid-template-columns:1fr}}}`
  const script = `(function(config){
var root=document.getElementById(config.rootId);if(!root)return;
var form=root.querySelector('form[data-site-draft-form]');if(!form||form.hasAttribute('data-ld-initialized'))return;form.setAttribute('data-ld-initialized','');
var status=root.querySelector('[data-ld-status]');
function control(field){return root.querySelector('#'+config.rootId+'-field-'+field.id);}
function errorFor(field){return root.querySelector('#'+config.rootId+'-field-'+field.id+'-error');}
function check(field){var input=control(field),error=errorFor(field),valid=input.checkValidity(),message='';if(!valid){message=(input.validity.valueMissing?config.messages.required:input.validity.typeMismatch?config.messages.invalidValue:input.validity.badInput?config.messages.invalidNumber:config.messages.invalidField).split('{label}').join(field.label);}input.setAttribute('aria-invalid',String(!valid));error.textContent=message;error.hidden=valid;return valid;}
config.fields.forEach(function(field){var input=control(field);function changed(){if(input.getAttribute('aria-invalid')==='true')check(field);status.textContent=config.messages.changed;}input.addEventListener('input',changed);input.addEventListener('change',changed);input.addEventListener('blur',function(){check(field);});});
form.addEventListener('submit',function(event){event.preventDefault();var first=null;config.fields.forEach(function(field){if(!check(field)&&!first)first=control(field);});if(first){status.textContent=config.messages.validationFailed;first.focus();return;}var values=Object.create(null);config.fields.forEach(function(field){values[field.id]=control(field).value;});try{localStorage.setItem(config.storageKey,JSON.stringify({version:1,values:values}));status.textContent=config.messages.saved;}catch(error){status.textContent=config.messages.saveFailed;}});
root.querySelector('[data-ld-clear]').addEventListener('click',function(){try{localStorage.removeItem(config.storageKey);}catch(error){status.textContent=config.messages.clearFailed;return;}form.reset();config.fields.forEach(function(field){control(field).removeAttribute('aria-invalid');var error=errorFor(field);error.textContent='';error.hidden=true;});status.textContent=config.messages.cleared;control(config.fields[0]).focus();});
try{var saved=localStorage.getItem(config.storageKey);if(saved!==null){var data=JSON.parse(saved);if(!data||data.version!==1||!data.values||typeof data.values!=='object'||Array.isArray(data.values)||config.fields.some(function(field){return typeof data.values[field.id]!=='string';}))throw Error('Invalid saved draft');var incomplete=false;config.fields.forEach(function(field){var input=control(field);input.value=data.values[field.id];if(input.value!==data.values[field.id])incomplete=true;});status.textContent=incomplete?config.messages.partiallyRestored:config.messages.restored;}}catch(error){status.textContent=config.messages.restoreFailed;}
})(${json({ rootId, storageKey: plan.storageKey, fields: plan.fields, messages })});`
  return { rootId, storageKey: plan.storageKey, markup, css, script }
}
