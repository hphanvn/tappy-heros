/**
 * Map TaskCategory → Evolution category_hint for Rules / LLM class assign.
 */

import type { TaskCategory } from '../entities/ChoreTask.js';
import type { CategoryHint } from './RulesClassAssigner.js';

export function categoryHintFromTaskCategory(category: TaskCategory): CategoryHint {
  switch (category) {
    case 'HYGIENE':
      return 'hygiene';
    case 'NUTRITION':
      return 'care_health';
    case 'RESPONSIBILITY':
      return 'chores_cleaning';
    case 'ACADEMIC':
      return 'academic';
    case 'CUSTOM':
    default:
      return 'custom';
  }
}
