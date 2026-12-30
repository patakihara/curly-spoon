// Generated from dateField.json by design/build.js — edit the .json, not this file.
import type { RangeFieldProps, RangeFieldVisuals } from '../rangeField/rangeField';

/** The platform's own date input in our field's look, for a date param: one field, or two (from – to) for a range. An end left empty is open. Each field narrows in a small room; `scheme` tells the platform whether its own glyphs and picker are dark or light.
 *  Extends rangeField. */
export interface DateFieldProps extends RangeFieldProps {
  label: string;
}

/** Its sizes and colours. */
export interface DateFieldVisuals extends RangeFieldVisuals {
  scheme: string;
}
export type DateFieldState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
