import React, { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AuditTab } from './AuditTab.js';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { TaskDefinition, TaskExecution } from '../../domain/entities/ChoreTask.js';
import { PointLedger } from '../../domain/entities/PointLedger.js';
import { useT } from '../../i18n/index.js';

interface ReviewPageProps {
  childrenList: ChildProfile[];
  selectedChild: ChildProfile | null;
  executions: TaskExecution[];
  tasks: TaskDefinition[];
  ledger: PointLedger;
  isSyncing: boolean;
  onSelectChild: (child: ChildProfile) => void;
  onApproveTask: (
    executionId: string,
    checklistAnswers?: Record<string, boolean>
  ) => void;
  onRevokeTask: (executionId: string, reason: string) => void;
  onAutoApproveAll: () => void;
  midnightAutoApprove?: boolean;
  onToggleMidnightAutoApprove?: (enabled: boolean) => void;
  onDispatchReconcileToHub: (
    revocations: Array<{ taskId: string; deductPoints: number; reason: string }>
  ) => void;
  /** When false, hide AI Coach training checklists / audit hints. */
  hubReadyForPremium?: boolean;
}

export const ReviewPage: React.FC<ReviewPageProps> = ({
  childrenList,
  selectedChild,
  executions,
  tasks,
  ledger,
  isSyncing,
  onSelectChild,
  onApproveTask,
  onRevokeTask,
  onAutoApproveAll,
  midnightAutoApprove,
  onToggleMidnightAutoApprove,
  onDispatchReconcileToHub,
  hubReadyForPremium = false,
}) => {
  const { childId } = useParams();
  const navigate = useNavigate();
  const t = useT();
  const scopedChild = childId
    ? (childrenList.find((c) => c.id === childId) ?? null)
    : null;
  const child = scopedChild ?? selectedChild ?? childrenList[0] ?? null;
  // Household Review (/review) must classify by kid; /review/:childId stays single-kid.
  const groupByChild = !childId;

  useEffect(() => {
    if (scopedChild) onSelectChild(scopedChild);
  }, [scopedChild, onSelectChild]);

  const filtered = childId
    ? executions.filter((e) => e.childId === childId)
    : executions;

  return (
    <div className="space-y-3">
      {childId && (
        <button
          type="button"
          onClick={() => navigate('/home')}
          className="text-xs font-bold text-vibrant-mint px-1"
        >
          ← {t('review.backHome')}
        </button>
      )}
      <AuditTab
        executions={filtered}
        tasks={tasks}
        ledger={ledger}
        child={child}
        childrenList={childrenList}
        groupByChild={groupByChild}
        onApproveTask={onApproveTask}
        onRevokeTask={onRevokeTask}
        onAutoApproveAll={onAutoApproveAll}
        midnightAutoApprove={midnightAutoApprove}
        onToggleMidnightAutoApprove={onToggleMidnightAutoApprove}
        onDispatchReconcileToHub={onDispatchReconcileToHub}
        isDispatching={isSyncing}
        hubReadyForPremium={hubReadyForPremium}
      />
    </div>
  );
};
