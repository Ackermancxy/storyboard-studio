import * as THREE from "three";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildProp } from "../src/scene/props";
import { EnvironmentRig } from "../src/scene/environment";
import { normalizeProject } from "../src/state/normalize";

beforeEach(() => {
  const fade = { addColorStop() {} };
  const ctx = new Proxy({createRadialGradient: () => fade}, {
    get: (obj,key) => Reflect.get(obj,key) ?? (() => {}),
  });
  vi.stubGlobal("document", { createElement: () => ({getContext: () => ctx}) });
});
afterEach(() => vi.unstubAllGlobals());

function prop(shape: string, id = "P1") {
  return buildProp({id:shape,shape,name:shape,type:"procedural"}, {model:shape,id,position:[0,0]});
}

test.each(["tree","sakura","hedge","bush"])("%s retains its shape across renders", shape => {
  function geometry(id: string) {
    const group = prop(shape,id);
    expect(group.children.length).toBeLessThanOrEqual(3);
    const mesh = group.getObjectsByProperty("isMesh", true).find(o => (o as THREE.Mesh).geometry.getAttribute("color")) as THREE.Mesh;
    const geometry = mesh.geometry;
    expect(geometry.getAttribute("uv").count).toBe(geometry.getAttribute("position").count);
    geometry.computeBoundingSphere();
    expect(geometry.boundingSphere!.radius).toBeGreaterThan(0);
    return Array.from(geometry.getAttribute("position").array.slice(0,24));
  }
  expect(geometry("P1")).toEqual(geometry("P1"));
  expect(geometry("P1")).not.toEqual(geometry("P2"));
});

test("changing ground keeps the studio floor and sky independent", () => {
  const scene = new THREE.Scene();
  const env = new EnvironmentRig(scene, new THREE.HemisphereLight());
  for (const ground of ["grass","studio","water","dirt","grass"]) {
    for (let i=0; i<2; i++) expect(env.apply({sky:"studio",ground})).toBe(ground==="studio");
    const surface = scene.children.find(o => (o as THREE.Mesh).geometry?.type === "CircleGeometry") as THREE.Mesh;
    if (ground!=="studio") {
      const material = surface.material as THREE.MeshStandardMaterial;
      expect(material.map).toBeTruthy();
      if (ground!=="water") expect(material.color.getHex()).toBe(0xffffff);
    }
  }
});

test("both forearm side offsets survive import independently of wrist limits", () => {
  const joints = {lowerArm_L:{side:59},lowerArm_R:{side:-70},hand_R:{side:-30}};
  const input = {shots:[{actors:[{id:"A",model:"man",pose:{preset:"arms_crossed",joints}}]}]};
  const {project} = normalizeProject(input,{characters:["man"],props:[]});
  expect(project.shots[0].actors[0].pose.joints).toEqual(joints);
});
