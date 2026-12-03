interface CorpusFreeSewingDesign {
  new(settings: {
    measurements: Record<string,number | undefined>;
    options: {size?:number};
    sa: number;
    complete: boolean;
    embed: boolean;
  }): {
    parts: Record<string,{hidden?:boolean;width:number;height:number}>[];
    use(plugin:unknown):void;
    draft():void;
    render():string;
  };
  patternConfig: {measurements:readonly string[]};
}

declare module '@freesewing/aaron' { export const Aaron:CorpusFreeSewingDesign; }
declare module '@freesewing/hortensia' { export const Hortensia:CorpusFreeSewingDesign; }
declare module '@freesewing/octoplushy' { export const Octoplushy:CorpusFreeSewingDesign; }
declare module '@freesewing/sandy' { export const Sandy:CorpusFreeSewingDesign; }
declare module '@freesewing/teagan' { export const Teagan:CorpusFreeSewingDesign; }
declare module '@freesewing/plugin-theme' { export const pluginTheme:unknown; }
