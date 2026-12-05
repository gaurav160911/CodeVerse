import { Handle, Position, type NodeProps } from '@xyflow/react';
export function SourceNode({ data }: NodeProps) {
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <div className={`source-node ${data.cyclic ? 'cycle-node' : ''}`}>
        <span className="source-node-icon">{data.cluster ? '▣' : data.line ? 'ƒ' : '◇'}</span>
        <div>
          <strong>{String(data.title ?? data.label)}</strong>
          <small>{String(data.subtitle ?? '')}</small>
        </div>
        {!!data.cyclic && <span title="Circular dependency" className="cycle-dot" />}
      </div>
      <Handle type="source" position={Position.Right} />
    </>
  );
}
