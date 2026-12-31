<script lang="ts">
  type IconName =
    | 'select'
    | 'eyeDropper'
    | 'tracer'
    | 'measure'
    | 'text'
    | 'symbol'
    | 'line'
    | 'polyline'
    | 'midPointLine'
    | 'constructionLine'
    | 'smartWall'
    | 'parallelLine'
    | 'rectangle'
    | 'circle'
    | 'circleOpposite'
    | 'circle3Point'
    | 'circleTangent'
    | 'ellipse'
    | 'ellipseCenter2Point'
    | 'ellipseOppositeCorner'
    | 'ellipseCenter3Point'
    | 'ellipseCorner3Point'
    | 'polygonInscribed'
    | 'polygonCircumscribed'
    | 'parallelogram'
    | 'arc'
    | 'arc3Point'
    | 'arcTangent'
    | 'dimension'
    | 'dimensionHorizontalBaseline'
    | 'dimensionVerticalBaseline'
    | 'dimensionHorizontalChain'
    | 'dimensionVerticalChain'
    | 'dimensionObliqueBaseline'
    | 'dimensionObliqueChain'
    | 'dimensionPerpendicularBaseline'
    | 'dimensionPerpendicularChain'
    | 'dimensionHorizontalOrdinate'
    | 'dimensionVerticalOrdinate'
    | 'dimensionPerpendicularOrdinate'
    | 'trim'
    | 'cornerTrim'
    | 'split'
    | 'divide'
    | 'extend'
    | 'fillet'
    | 'chamfer'
    | 'chamferAngular'
    | 'move'
    | 'copy'
    | 'cut'
    | 'paste'
    | 'rotate'
    | 'mirror'
    | 'scale'
    | 'stretch'
    | 'duplicateLinear'
    | 'duplicatePolar'
    | 'offset'
    | 'copyPath'
    | 'group'
    | 'delete'
    | 'snap'
    | 'grid'
    | 'origin'
    | 'zoomIn'
    | 'zoomOut'
    | 'zoomPrevious'
    | 'fit'
    | 'layers'
    | 'layerGroups'
    | 'settings'
    | 'drawingSettings'
    | 'fileMenu'
    | 'editMenu'
    | 'help'
    | 'keyboard'
    | 'newFile'
    | 'openFile'
    | 'saveFile'
    | 'saveAs'
    | 'importFile'
    | 'exportFile'
    | 'undo'
    | 'redo'
    | 'bringToFront'
    | 'sendToBack'
    | 'hatch'
    | 'fill'
    | 'visible'
    | 'locked'
    | 'unlocked'
    | 'hidden'
    | 'grip'
    | 'deleteLayer'
    | 'chevronUp'
    | 'chevronDown'
    | 'triangleDown'
    | 'check'
    | 'connect';
  let { name }: { name: IconName } = $props();
</script>

<svg
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === 'select'}
    <path d="m5 3 14 10-7 1-3 6L5 3Z" />
  {:else if name === 'eyeDropper'}
    <path d="m14 5 5 5M12 7l5 5-8 8H4v-5l8-8Z" /><path d="m14 5 2-2 5 5-2 2" />
  {:else if name === 'tracer'}
    <path d="M5 5h14v14H5Z" /><path d="m5 5 4 4m10 6-4-4" /><circle
      cx="12"
      cy="12"
      r="1.6"
    />
  {:else if name === 'measure'}
    <path d="m3 17 14-14 4 4L7 21l-4-4Z" /><path
      d="m7 13 2 2M10 10l2 2M13 7l2 2"
    />
  {:else if name === 'text'}
    <path d="M4 5h16M12 5v14M8 19h8" />
  {:else if name === 'symbol'}
    <path d="M4 20V4h16v16M4 20 20 4M4 4a16 16 0 0 1 16 16" />
  {:else if name === 'line'}
    <path d="m5 19 14-14" />
  {:else if name === 'polyline'}
    <path d="m4 18 5-10 6 6 5-8" /><circle cx="4" cy="18" r="1" /><circle
      cx="9"
      cy="8"
      r="1"
    /><circle cx="15" cy="14" r="1" /><circle cx="20" cy="6" r="1" />
  {:else if name === 'midPointLine'}
    <path d="M3 12h18" /><circle
      cx="12"
      cy="12"
      r="2"
      fill="currentColor"
      stroke="none"
    /><circle cx="3" cy="12" r="1" /><circle cx="21" cy="12" r="1" />
  {:else if name === 'constructionLine'}
    <path d="M3 12h18" stroke-dasharray="4 2" /><circle
      cx="3"
      cy="12"
      r="1"
    /><circle cx="21" cy="12" r="1" />
  {:else if name === 'smartWall'}
    <path d="M3 9h18M3 15h18" /><path d="M3 9v6M21 9v6" />
  {:else if name === 'parallelLine'}
    <path d="M3 8h18M3 16h18" /><path
      d="m3 8 2-2M3 8l2 2M21 16l-2-2M21 16l-2 2"
    />
  {:else if name === 'rectangle'}
    <rect x="5" y="6" width="14" height="12" rx=".5" />
  {:else if name === 'circle'}
    <circle cx="12" cy="12" r="7" />
  {:else if name === 'circleOpposite'}
    <circle cx="12" cy="12" r="7" /><path d="M5 5 19 19" /><circle
      cx="5"
      cy="5"
      r="1.5"
      fill="currentColor"
      stroke="none"
    /><circle cx="19" cy="19" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'circle3Point'}
    <circle cx="12" cy="12" r="7" /><circle
      cx="12"
      cy="5"
      r="1.5"
      fill="currentColor"
      stroke="none"
    /><circle cx="6" cy="17" r="1.5" fill="currentColor" stroke="none" /><circle
      cx="18"
      cy="17"
      r="1.5"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === 'circleTangent'}
    <circle cx="12" cy="12" r="5" /><path d="M3 12h4M17 12h4" /><circle
      cx="3"
      cy="12"
      r="1.5"
      fill="currentColor"
      stroke="none"
    /><circle cx="21" cy="12" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'ellipse'}
    <ellipse cx="12" cy="12" rx="11" ry="7" />
  {:else if name === 'ellipseCenter2Point'}
    <ellipse cx="12" cy="12" rx="9" ry="6" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="21" cy="18" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'ellipseOppositeCorner'}
    <ellipse cx="12" cy="12" rx="9" ry="6" />
    <circle cx="3" cy="6" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="21" cy="18" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'ellipseCenter3Point'}
    <ellipse cx="12" cy="12" rx="9" ry="6" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="6" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="21" cy="18" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'ellipseCorner3Point'}
    <ellipse cx="12" cy="12" rx="9" ry="6" />
    <circle cx="3" cy="6" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="21" cy="6" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="21" cy="18" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'polygonInscribed'}
    <polygon
      points="12,3 20,8 20,16 12,21 4,16 4,8"
      fill="none"
      stroke="currentColor"
    />
    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
  {:else if name === 'polygonCircumscribed'}
    <polygon
      points="12,2 21,7 21,17 12,22 3,17 3,7"
      fill="none"
      stroke="currentColor"
    />
    <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" />
  {:else if name === 'parallelogram'}
    <polygon points="2,18 16,18 22,6 8,6" fill="none" stroke="currentColor" />
  {:else if name === 'arc'}
    <path d="M5 18a9 9 0 0 1 13-13" /><path d="M5 15v3h3" />
  {:else if name === 'arc3Point'}
    <path d="M4 18a10 10 0 0 1 16 0" /><circle
      cx="4"
      cy="18"
      r="1.5"
      fill="currentColor"
      stroke="none"
    /><circle cx="12" cy="8" r="1.5" fill="currentColor" stroke="none" /><circle
      cx="20"
      cy="18"
      r="1.5"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === 'arcTangent'}
    <path d="M4 18a10 10 0 0 1 16 0" /><path d="M4 10v16" />
  {:else if name === 'dimension'}
    <path d="M4 6v12M20 6v12" /><path d="M4 12h5M15 12h5" /><path
      d="m7 10-3 2 3 2M17 10l3 2-3 2"
    />
  {:else if name === 'dimensionHorizontalBaseline'}
    <path d="M4 3v18M4 7h8M4 12h12M4 17h16M12 5v4M16 9v6M20 14v6" />
  {:else if name === 'dimensionVerticalBaseline'}
    <path d="M3 20h18M7 20v-8M12 20v-12M17 20v-16M5 12h4M9 8h6M14 4h6" />
  {:else if name === 'dimensionHorizontalChain'}
    <path d="M4 3v18M12 3v18M20 3v18" /><path d="M4 12h16" /><path
      d="m7 10-3 2 3 2M17 10l3 2-3 2"
    />
  {:else if name === 'dimensionVerticalChain'}
    <path d="M3 4h18M3 12h18M3 20h18" /><path d="M12 4v16" /><path
      d="m10 7 2-3 2 3M10 17l2 3 2-3"
    />
  {:else if name === 'dimensionObliqueBaseline'}
    <path d="M3 15 9 21" /><path d="M5 17 11 11M7 19 16 10M9 21 21 9" /><path
      d="m10 10 2 2M15 9l2 2M20 8l2 2"
    />
  {:else if name === 'dimensionObliqueChain'}
    <path d="M4 18 10 12 16 6" /><path d="M6 20 12 14 18 8" /><path
      d="M10 12 12 14M16 6 18 8"
    />
  {:else if name === 'dimensionPerpendicularBaseline'}
    <path d="M3 21h18M6 21V9M11 21V4M16 21v-7" /><path
      d="M6 9h5M11 4h5M16 14h5"
    />
  {:else if name === 'dimensionPerpendicularChain'}
    <path d="M3 21h18" /><path d="M10 21V8" /><path d="M16 8v4" /><path
      d="M8 14h2M8 8h8M14 12h2"
    />
  {:else if name === 'dimensionHorizontalOrdinate'}
    <path d="M4 3v18" /><path d="M4 12h16" /><path
      d="M8 12V7M12 12V5M16 12V8"
    />
  {:else if name === 'dimensionVerticalOrdinate'}
    <path d="M3 20h18" /><path d="M12 20V4" /><path
      d="M12 16h5M12 10h7M12 6h4"
    />
  {:else if name === 'dimensionPerpendicularOrdinate'}
    <path d="M3 21h18" /><path d="M6 21V9M11 21V4M16 21v-7" /><path
      d="M6 9h5M11 4h5M16 14h5M3 12h18"
    />
  {:else if name === 'trim'}
    <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path
      d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"
    />
  {:else if name === 'cornerTrim'}
    <path d="M3 20h9V9" /><path
      d="M15 20h6M12 3v6"
      stroke-dasharray="3 3"
    /><circle cx="12" cy="20" r="1.5" fill="currentColor" stroke="none" />
  {:else if name === 'split'}
    <path d="M3 12h7m4 0h7" /><path d="M12 3v18" stroke-dasharray="3 3" />
  {:else if name === 'divide'}
    <path d="M3 12h18" /><path d="M9 8v8M15 8v8" />
  {:else if name === 'extend'}
    <path d="M3 12h13m-3-3 3 3-3 3M19 4v16" />
  {:else if name === 'fillet'}
    <path d="M4 20V10a6 6 0 0 1 6-6h10" />
  {:else if name === 'chamfer'}
    <path d="M4 20V10l6-6h10" />
  {:else if name === 'chamferAngular'}
    <path d="M4 20V10l14-4h2" /><path d="M14 7a5 5 0 0 1 4-1" />
  {:else if name === 'move'}
    <path
      d="M12 3v18m-3-3 3 3 3-3M9 6l3-3 3 3M3 12h18m-3-3 3 3-3 3M6 9l-3 3 3 3"
    />
  {:else if name === 'copy'}
    <rect x="8" y="8" width="12" height="12" rx="1" /><path
      d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"
    />
  {:else if name === 'cut'}
    <circle cx="6" cy="7" r="2.5" /><circle cx="6" cy="17" r="2.5" /><path
      d="m8 8 12 9M8 16 20 7M12 12l-4 3"
    />
  {:else if name === 'paste'}
    <path
      d="M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"
    /><rect x="9" y="3" width="6" height="4" rx="1" /><path
      d="M8 13h8m-4-4v8"
    />
  {:else if name === 'rotate'}
    <path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4h-4" />
  {:else if name === 'mirror'}
    <path d="M12 3v18" stroke-dasharray="3 3" /><path
      d="M9 7 4 12l5 5V7Z"
    /><path d="m15 7 5 5-5 5V7Z" />
  {:else if name === 'scale'}
    <path d="M4 9V4h5M20 15v5h-5" /><path d="m4 4 5 5m11 11-5-5" />
  {:else if name === 'stretch'}
    <path d="M4 4v16" /><path d="M8 12h12m-4-4 4 4-4 4" />
  {:else if name === 'duplicateLinear'}
    <rect x="3" y="5" width="6" height="5" rx="1" /><rect
      x="15"
      y="5"
      width="6"
      height="5"
      rx="1"
    /><rect x="3" y="14" width="6" height="5" rx="1" /><rect
      x="15"
      y="14"
      width="6"
      height="5"
      rx="1"
    />
  {:else if name === 'duplicatePolar'}
    <circle cx="12" cy="12" r="3" /><circle cx="12" cy="4" r="1.5" /><circle
      cx="19"
      cy="16"
      r="1.5"
    /><circle cx="5" cy="16" r="1.5" />
  {:else if name === 'offset'}
    <path d="M3 17 17 3M7 21 21 7" />
  {:else if name === 'copyPath'}
    <path d="M4 18c4-10 8 4 16-10" stroke-dasharray="3 3" /><circle
      cx="4"
      cy="18"
      r="1.5"
    /><circle cx="20" cy="8" r="1.5" />
  {:else if name === 'group'}
    <rect x="3" y="4" width="8" height="7" rx="1" /><rect
      x="13"
      y="13"
      width="8"
      height="7"
      rx="1"
    /><path d="M11 7h3a2 2 0 0 1 2 2v4M13 17h-3a2 2 0 0 1-2-2v-4" />
  {:else if name === 'delete'}
    <path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  {:else if name === 'snap'}
    <path d="M12 3v3m0 12v3M3 12h3m12 0h3" /><circle
      cx="12"
      cy="12"
      r="6.5"
    /><path d="m12 9 3 3-3 3-3-3 3-3Z" />
  {:else if name === 'grid'}
    {#each [6, 12, 18] as y}
      {#each [6, 12, 18] as x}
        <circle cx={x} cy={y} r="1.6" fill="currentColor" stroke="none" />
      {/each}
    {/each}
  {:else if name === 'origin'}
    <path d="M6 19V5m0 0L3.5 8M6 5l2.5 3M6 19h13m0 0-3-2.5M19 19l-3 2.5" />
  {:else if name === 'zoomIn'}
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5M11 8v6M8 11h6" />
  {:else if name === 'zoomOut'}
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5M8 11h6" />
  {:else if name === 'zoomPrevious'}
    <circle cx="11" cy="11" r="6.5" /><path
      d="m16 16 5 5M14 8l-4 3 4 3M10 11h5"
    />
  {:else if name === 'fit'}
    <path
      d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"
    />
  {:else if name === 'editMenu'}
    <path d="m4 16-1 5 5-1L20 8l-4-4L4 16Z" /><path d="m13 7 4 4" />
  {:else if name === 'fileMenu'}
    <path
      d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11l2 2h5.5A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5Z"
    /><path d="M4 9h16" />
  {:else if name === 'newFile'}
    <path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path
      d="M13 3v6h6M16 5h6m-3-3v6"
    />
  {:else if name === 'openFile'}
    <path
      d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v2M3 6v12a2 2 0 0 0 2 2h7"
    /><path d="m15 15 3-3 3 3m-3-3v8" />
  {:else if name === 'saveFile'}
    <path
      d="M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"
    /><path d="M7 3v6h10V3M7 21v-8h10v8" />
  {:else if name === 'saveAs'}
    <path d="M5 3h11l4 4v5M5 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8" /><path
      d="M7 3v6h9M7 21v-8h8m3 1 4 4m-4-4-4 4"
    />
  {:else if name === 'importFile'}
    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path
      d="M14 3v6h6M12 18v-6m-3 3 3-3 3 3"
    />
  {:else if name === 'exportFile'}
    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path
      d="M14 3v6h6M12 12v6m-3-3 3 3 3-3"
    />
  {:else if name === 'help'}
    <circle cx="12" cy="12" r="9" /><path
      d="M9.5 9a2.5 2.5 0 1 1 3.4 2.33c-.8.4-.9 1-.9 1.67"
    /><path d="M12 17h.01" />
  {:else if name === 'keyboard'}
    <rect x="2" y="6" width="20" height="12" rx="2" /><path
      d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"
    />
  {:else if name === 'layers'}
    <path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path
      d="m3 17 9 5 9-5"
    />
  {:else if name === 'layerGroups'}
    <rect x="2.5" y="2.5" width="19" height="19" rx="3" /><path
      d="m12 6 6 3.5-6 3.5-6-3.5 6-3.5Z"
    /><path d="m6 13.5 6 3.5 6-3.5" />
  {:else if name === 'settings' || name === 'drawingSettings'}
    {#if name === 'drawingSettings'}
      <!-- Cut-out so the paper sheet sits on top of the gear's lower-right quadrant. -->
      <mask id="drawing-settings-cutout">
        <rect width="24" height="24" fill="white" stroke="none" />
        <rect
          x="12.2"
          y="11.2"
          width="11"
          height="12"
          fill="black"
          stroke="none"
        />
      </mask>
    {/if}
    <g
      mask={name === 'drawingSettings'
        ? 'url(#drawing-settings-cutout)'
        : undefined}
    >
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
      /><circle cx="12" cy="12" r="3" />
    </g>
    {#if name === 'drawingSettings'}
      <path d="M13.5 12.5H19l2.5 2.5V22h-8Z" /><path d="M19 12.5V15h2.5" />
    {/if}
  {:else if name === 'undo'}
    <path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  {:else if name === 'redo'}
    <path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  {:else if name === 'bringToFront'}
    <path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Z" /><path
      d="m4 12 8 4.5 8-4.5"
    /><path d="M12 21v-5m-3 3 3-3 3 3" />
  {:else if name === 'sendToBack'}
    <path d="M12 3v5m-3-3 3 3 3-3" /><path
      d="m12 10 8 4.5-8 4.5-8-4.5L12 10Z"
    /><path d="m4 19 8 4.5 8-4.5" />
  {:else if name === 'hatch'}
    <rect x="4" y="4" width="16" height="16" rx="1" /><path
      d="M4 12 12 4M4 20 20 4M12 20 20 12"
    />
  {:else if name === 'fill'}
    <rect
      x="4"
      y="4"
      width="16"
      height="16"
      rx="1"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === 'visible'}
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle
      cx="12"
      cy="12"
      r="3"
    />
  {:else if name === 'locked'}
    <rect x="5" y="11" width="14" height="10" rx="2" /><path
      d="M8 11V7a4 4 0 0 1 8 0v4"
    />
  {:else if name === 'unlocked'}
    <rect x="5" y="11" width="14" height="10" rx="2" /><path
      d="M8 11V7a4 4 0 0 1 7.5-2"
    />
  {:else if name === 'hidden'}
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><path
      d="M4 4l16 16"
    />
  {:else if name === 'grip'}
    <circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" /><circle
      cx="15"
      cy="6"
      r="1.2"
      fill="currentColor"
      stroke="none"
    /><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle
      cx="15"
      cy="12"
      r="1.2"
      fill="currentColor"
      stroke="none"
    /><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" /><circle
      cx="15"
      cy="18"
      r="1.2"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === 'deleteLayer'}
    <path d="M6 6l12 12M18 6 6 18" />
  {:else if name === 'chevronUp'}
    <path d="m6 15 6-6 6 6" />
  {:else if name === 'chevronDown'}
    <path d="m6 9 6 6 6-6" />
  {:else if name === 'triangleDown'}
    <path d="M5 8 19 8 12 18Z" fill="currentColor" stroke="none" />
  {:else if name === 'check'}
    <path d="m4 12 5 5L20 6" />
  {:else if name === 'connect'}
    <path
      d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
    /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  {/if}
</svg>
