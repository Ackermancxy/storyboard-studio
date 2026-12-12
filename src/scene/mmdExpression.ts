import type { Object3D, Mesh } from "three";
import type { Expression } from "../types";

// 只使用已有的面部表情键，不触碰服装、材质或其它形变。
const weights: Record<Expression, Record<string, number>> = {
  smile: { "笑い": 0.19, "わらい": 0.32, "い": 0.19 },
  laugh: { "笑い": 0.88, "わらい": 0.48, "あ": 0.34 },
  surprise: { "上": 0.28, "お": 0.27 },
  pensive: { "困る": 0.36, "まばたき": 0.14, "む": 0.16 },
};

export function bindMmdExpression(root: Object3D) {
  const keys: { values: number[]; index: number; name: string; rest: number }[] = [];
  const allowed = new Set(Object.values(weights).flatMap(v => Object.keys(v)));
  root.traverse(obj => {
    const mesh = obj as Mesh;
    const values = mesh.morphTargetInfluences;
    if (!values || !mesh.morphTargetDictionary) return;
    for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
      if (allowed.has(name)) keys.push({ values, index, name, rest: values[index] });
    }
  });
  if (!keys.length) return;
  return (expression?: Expression) => {
    for (const { values, index, name, rest } of keys) {
      values[index] = expression ? weights[expression]?.[name] ?? rest : rest;
    }
  };
}
