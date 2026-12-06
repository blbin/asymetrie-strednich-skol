import * as echarts from "echarts/core";
import {
  BarChart,
  CustomChart,
  EffectScatterChart,
  LineChart,
  LinesChart,
  SankeyChart,
  ScatterChart,
} from "echarts/charts";
import {
  AxisPointerComponent,
  DataZoomComponent,
  GeoComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  CustomChart,
  LineChart,
  ScatterChart,
  EffectScatterChart,
  SankeyChart,
  LinesChart,
  AxisPointerComponent,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  GeoComponent,
  GraphicComponent,
  MarkLineComponent,
  DataZoomComponent,
  LabelLayout,
  CanvasRenderer,
]);

export { echarts };
export type { ECharts } from "echarts/core";
