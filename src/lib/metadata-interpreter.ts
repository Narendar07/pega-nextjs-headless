import type {
  UIResources,
  ViewComponent,
  RenderedField,
  ComponentConfig,
} from '@/types/pega';

/**
 * Maps Pega component types to our internal types.
 * This is the core of the metadata interpreter — ConstellationJS
 * does this automatically, but in headless mode we do it ourselves.
 */
const COMPONENT_TYPE_MAP: Record<string, string> = {
  TextInput: 'text',
  TextArea: 'textarea',
  Phone: 'phone',
  Email: 'email',
  URL: 'url',
  Integer: 'integer',
  Decimal: 'decimal',
  Currency: 'currency',
  Percentage: 'percentage',
  Boolean: 'checkbox',
  Checkbox: 'checkbox',
  RadioButtons: 'radio',
  Dropdown: 'dropdown',
  AutoComplete: 'autocomplete',
  Date: 'date',
  DateTime: 'datetime',
  Time: 'time',
  Attachment: 'attachment',
  RichText: 'richtext',
  DisplayText: 'display',
  // Layout types
  View: 'view',
  Region: 'region',
  FlowContainer: 'flowcontainer',
  DefaultForm: 'defaultform',
  Stages: 'stages',
  Reference: 'reference',
  CaseView: 'caseview',
  CaseSummary: 'casesummary',
};

/**
 * Extracts the property reference from a config value string.
 * Pega uses formats like "@P .FirstName" or "@ASSOCIATED .City"
 */
function extractPropertyRef(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Remove @P, @ASSOCIATED, @CLASS prefixes and trim
  return value.replace(/^@[A-Z]+\s+/, '').replace(/^\./, '').trim();
}

/**
 * Resolves the actual field label from config.
 * Pega uses "@FL .PropertyName" format for field labels.
 */
function resolveLabel(config: ComponentConfig): string {
  const label = config.label || config.name || '';
  if (typeof label === 'string' && label.startsWith('@FL ')) {
    // Extract property name and humanize it
    const propName = label.replace('@FL .', '');
    return propName
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim();
  }
  return label;
}

/**
 * Recursively walks the uiResources component tree and extracts
 * renderable fields with their types, labels, and current values.
 */
export function extractFields(
  uiResources: UIResources | undefined,
  caseContent: Record<string, unknown> = {}
): RenderedField[] {
  if (!uiResources?.root) return [];

  const fields: RenderedField[] = [];

  function walkComponent(component: ViewComponent) {
    const { type, config, children } = component;
    const mappedType = COMPONENT_TYPE_MAP[type];

    // Skip layout containers — just recurse into children
    if (
      ['view', 'region', 'flowcontainer', 'defaultform', 'reference'].includes(
        mappedType || ''
      )
    ) {
      children?.forEach(walkComponent);
      return;
    }

    // For field components, extract the field info
    if (mappedType && config) {
      const fieldID = extractPropertyRef(config.value);
      if (!fieldID) {
        // No field reference, might be a display-only component
        children?.forEach(walkComponent);
        return;
      }

      const field: RenderedField = {
        type: mappedType,
        fieldID,
        label: resolveLabel(config),
        value: getNestedValue(caseContent, fieldID),
        required: config.required || false,
        readOnly: config.readOnly || false,
        disabled: config.disabled || false,
        placeholder: config.placeholder,
        helperText: config.helperText,
        maxLength: config.maxLength,
        config,
      };

      // Handle dropdown/radio options
      if (config.datasource?.records) {
        field.options = config.datasource.records.map((r) => ({
          key: r.key,
          text: r.text,
          value: r.value,
        }));
      }

      fields.push(field);
    }

    // Always recurse into children
    children?.forEach(walkComponent);
  }

  walkComponent(uiResources.root);
  return fields;
}

/**
 * Gets a nested value from an object using dot notation.
 * e.g., getNestedValue({ Address: { City: "Frisco" } }, "Address.City") => "Frisco"
 */
function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce((acc: unknown, part) => {
    if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, obj);
}

/**
 * Builds a flat content object from form data for API submission.
 * Handles nested properties by constructing the proper structure.
 */
export function buildContent(
  formData: Record<string, unknown>
): Record<string, unknown> {
  const content: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(formData)) {
    if (key.includes('.')) {
      // Handle nested properties like "Address.City"
      const parts = key.split('.');
      let current: Record<string, unknown> = content;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!current[parts[i]]) {
          current[parts[i]] = {};
        }
        current = current[parts[i]] as Record<string, unknown>;
      }
      current[parts[parts.length - 1]] = value;
    } else {
      content[key] = value;
    }
  }

  return content;
}

/**
 * Extracts validation errors from a DX API error response.
 * Returns a map of fieldID -> error message.
 */
export function extractValidationErrors(
  errorResponse: unknown
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (
    errorResponse &&
    typeof errorResponse === 'object' &&
    'errorDetails' in errorResponse
  ) {
    const details = (errorResponse as { errorDetails: Array<{ message: string; fieldID?: string }> }).errorDetails;
    if (Array.isArray(details)) {
      details.forEach((detail) => {
        if (detail.fieldID) {
          errors[detail.fieldID] = detail.message;
        }
      });
    }
  }

  return errors;
}
