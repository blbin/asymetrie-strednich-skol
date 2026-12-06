import * as echarts from "echarts/core";
import {
  BarChart,
  EffectScatterChart,
  LineChart,
  LinesChart,
  SankeyChart,
  ScatterChart,
} from "echarts/charts";
import {
  DataZoomComponent,
  GeoComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  LineChart,
  ScatterChart,
  EffectScatterChart,
  SankeyChart,
  LinesChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  GeoComponent,
  MarkLineComponent,
  DataZoomComponent,
  CanvasRenderer,
]);

export { echarts };
export type { ECharts } from "echarts/core";
