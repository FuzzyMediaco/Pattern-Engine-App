declare module 'clipper-lib' {
  type IntPoint = { X: number; Y: number };
  type Path = IntPoint[];
  type Paths = Path[];
  export enum JoinType {
    jtMiter = 2,
  }
  export enum EndType {
    etClosedPolygon = 4,
  }
  export enum PolyType {
    ptSubject,
    ptClip,
  }
  export enum ClipType {
    ctIntersection,
  }
  export enum PolyFillType {
    pftNonZero = 1,
  }
  export class ClipperOffset {
    constructor(miterLimit?: number, arcTolerance?: number);
    AddPath(path: Path, joinType: JoinType, endType: EndType): void;
    Execute(solution: Paths, delta: number): void;
  }
  export class Clipper {
    static SimplifyPolygon(path: Path, fill: PolyFillType): Paths;
    static Area(path: Path): number;
    AddPath(path: Path, type: PolyType, closed: boolean): boolean;
    Execute(
      type: ClipType,
      solution: Paths,
      subjectFill: PolyFillType,
      clipFill: PolyFillType,
    ): boolean;
  }
}
