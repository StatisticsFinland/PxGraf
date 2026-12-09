import { ETimeVariableInterval, EVariableType, EVisualizationType, IQueryVisualizationResponse } from '@statisticsfinland/pxvisualizer';
import { IFetchSavedQueryResponse, ISaveQueryResponse } from 'api/services/queries';
import { EDimensionType, IDimension, IContentDimensionValue } from 'types/cubeMeta';
import { IEditorContentsResponse, IVisualizationOptions } from 'types/editorContentsResponse';
import { FilterType, IValueFilter } from 'types/query';
import { IVisualizationSettings } from 'types/visualizationSettings';
import { VisualizationType } from 'types/visualizationType';
import { cubeMetadata, groupContents, rootContents, tablePath, tableReference, visualizationOptions } from './fixture';

type CubeRequest = IFetchSavedQueryResponse['query'];
type FilterRequest = { tableReference: typeof tableReference; filters: { [code: string]: IValueFilter }; virtualValueDefinitions: { [code: string]: string[] } };
type PreviewRequest = { query: CubeRequest; language: string; visualizationSettings: IVisualizationSettings };
type SaveRequest = { query: CubeRequest; settings: IVisualizationSettings; id: string; draft: boolean };
type SortingOptions = IVisualizationOptions['sortingOptions'];
type SortingOption = SortingOptions['default'][number];

const sortingOption = (code: string, en: string, fi: string, sv: string): SortingOption => ({
    code,
    description: { en, fi, sv },
});

const descendingSorting = sortingOption('descending', 'Descending', 'Laskeva', 'Fallande');
const ascendingSorting = sortingOption('ascending', 'Ascending', 'Nouseva', 'Stigande');
const sumSorting = sortingOption('sum', 'Sum', 'Summa', 'Summa');
const noSorting = sortingOption('no_sorting', 'Order is the same as in source data', 'Lähdedatan mukainen järjestys', 'Samma ordning som i källdata');
const reversedSorting = sortingOption('reversed', 'Order is reversed from source data', 'Lähdedatalle käänteinen järjestys', 'Omvänd ordning jämfört med källdata');

// Empty edits retain the base value, matching the server's CopyAndEdit behavior.
const mergeMultilingualEdit = (base: Record<string, string>, edit?: Record<string, string>) => ({
    ...base,
    ...Object.fromEntries(Object.entries(edit ?? {}).filter(([, value]) => value !== '')),
});

const savedQueries = new Map<string, IFetchSavedQueryResponse>();
let nextQueryId = 1;

const checkTable = (reference: typeof tableReference) => {
    if (reference?.name !== tableReference.name || reference.hierarchy?.join('/') !== tableReference.hierarchy.join('/')) {
        throw new Error('Unknown standalone table');
    }
};

const selectValues = (dimension: IDimension, filter?: IValueFilter, virtualCodes: string[] = []): string[] => {
    const codes = [...dimension.values.map(value => value.code), ...virtualCodes];
    const selected = Array.isArray(filter?.query) ? filter.query : [];
    switch (filter?.type) {
        case FilterType.Item: return codes.filter(code => selected.includes(code));
        case FilterType.InverseItem: return codes.filter(code => !selected.includes(code));
        case FilterType.Top: return codes.slice(Math.max(0, codes.length - (Number(filter.query) || 0)));
        case FilterType.From: {
            const index = codes.indexOf(String(filter.query));
            return index < 0 ? [] : codes.slice(index);
        }
        case FilterType.Regex: {
            try {
                const pattern = new RegExp(String(filter.query ?? ''));
                return codes.filter(code => pattern.test(code));
            } catch {
                return [];
            }
        }
        default: return codes;
    }
};

const resolveFilters = (request: FilterRequest) => {
    checkTable(request.tableReference);
    return Object.fromEntries(cubeMetadata.dimensions.map(dimension => [
        dimension.code,
        selectValues(dimension, request.filters?.[dimension.code], request.virtualValueDefinitions?.[dimension.code]),
    ]));
};

const selectedDimensions = (request: CubeRequest) => {
    checkTable(request.tableReference);
    return cubeMetadata.dimensions.map(dimension => {
        const dimensionQuery = request.variableQueries?.[dimension.code];
        const virtualCodes = dimensionQuery?.virtualValueDefinitions?.map(definition => definition.code) ?? [];
        const codes = selectValues(dimension, dimensionQuery?.valueFilter, virtualCodes);
        return { dimension, codes, selectable: dimensionQuery?.selectable ?? false };
    });
};

type SelectedDimension = ReturnType<typeof selectedDimensions>[number];

const multiValueDimensions = (selected: SelectedDimension[]) =>
    selected.filter(({ codes, selectable }) => !selectable && codes.length > 1);

const canPivot = (type: VisualizationType, selected: SelectedDimension[]): boolean => {
    const multi = multiValueDimensions(selected);
    if (multi.length !== 2) return false;
    const counts = multi.map(({ codes }) => codes.length);
    const time = selected.find(({ dimension }) => dimension.type === EDimensionType.Time);
    const timeCount = time?.selectable ? 1 : time?.codes.length ?? 0;
    switch (type) {
        case VisualizationType.GroupVerticalBarChart:
            return counts.every(count => count <= 4);
        case VisualizationType.GroupHorizontalBarChart:
            return timeCount <= 1 && counts.every(count => count <= 4);
        case VisualizationType.StackedVerticalBarChart:
        case VisualizationType.PercentVerticalBarChart:
            return timeCount === 1 && counts.every(count => count < 10);
        case VisualizationType.StackedHorizontalBarChart:
        case VisualizationType.PercentHorizontalBarChart:
            return counts.every(count => count < 10);
        default:
            return false;
    }
};

const getSortingOptions = (type: VisualizationType, selected: SelectedDimension[], allowPivot: boolean): SortingOptions => {
    if (type === VisualizationType.HorizontalBarChart) {
        return {
            default: [descendingSorting, ascendingSorting, noSorting, reversedSorting],
            pivoted: [],
        };
    }
    if (type === VisualizationType.PieChart) {
        return {
            default: [descendingSorting, ascendingSorting, noSorting],
            pivoted: [],
        };
    }

    if (![VisualizationType.GroupHorizontalBarChart, VisualizationType.StackedHorizontalBarChart,
        VisualizationType.PercentHorizontalBarChart].includes(type)) {
        return { default: [], pivoted: [] };
    }

    const multi = multiValueDimensions(selected);
    if (multi.length !== 2) return { default: [], pivoted: [] };

    const getOptions = (pivotRequested: boolean): SortingOption[] => {
        const rowCode = chartLayout(type, selected, pivotRequested).rowVariableCodes[0];
        const dimension = multi.find(item => item.dimension.code === rowCode);
        if (!dimension) return [];

        const options = dimension.codes.map(code => {
            const value = dimension.dimension.values.find(item => item.code === code);
            return sortingOption(code, value?.name.en ?? code, value?.name.fi ?? code, value?.name.sv ?? code);
        });
        if (type === VisualizationType.GroupHorizontalBarChart && dimension.dimension.type === EDimensionType.Time) {
            options.reverse();
        }
        return [...options, sumSorting, noSorting, reversedSorting];
    };

    return {
        default: getOptions(false),
        pivoted: allowPivot ? getOptions(true) : [],
    };
};

const chartLayout = (type: VisualizationType, selected: SelectedDimension[], pivotRequested: boolean) => {
    const multi = multiValueDimensions(selected);
    if ([VisualizationType.VerticalBarChart, VisualizationType.HorizontalBarChart, VisualizationType.PieChart].includes(type)) {
        if (multi.length !== 1) throw new Error(`${type} requires one non-selectable multivalue dimension`);
        return { rowVariableCodes: [], columnVariableCodes: [multi[0].dimension.code] };
    }
    if (type === VisualizationType.LineChart) {
        const time = multi.find(item => item.dimension.type === EDimensionType.Time);
        const ordinal = multi.filter(item => item.dimension.type === EDimensionType.Ordinal)
            .sort((a, b) => b.codes.length - a.codes.length)[0];
        const column = time ?? ordinal;
        if (!column) throw new Error('LineChart requires a non-selectable multivalue time or ordinal dimension');
        return {
            rowVariableCodes: multi.filter(item => item !== column).map(item => item.dimension.code),
            columnVariableCodes: [column.dimension.code],
        };
    }
    if (multi.length !== 2) throw new Error(`${type} requires two non-selectable multivalue dimensions`);
    const [first, second] = multi;
    const firstOrdinal = [EDimensionType.Time, EDimensionType.Ordinal].includes(first.dimension.type);
    const secondOrdinal = [EDimensionType.Time, EDimensionType.Ordinal].includes(second.dimension.type);
    let autoPivot: boolean;
    switch (type) {
        case VisualizationType.GroupVerticalBarChart:
            autoPivot = (firstOrdinal && !secondOrdinal && first.codes.length < 5 && second.codes.length < 5)
                || first.codes.length > second.codes.length;
            break;
        case VisualizationType.StackedVerticalBarChart:
        case VisualizationType.PercentVerticalBarChart:
            autoPivot = firstOrdinal !== secondOrdinal ? firstOrdinal : first.codes.length > second.codes.length;
            break;
        case VisualizationType.GroupHorizontalBarChart:
            autoPivot = (second.dimension.type === EDimensionType.Time && second.codes.length === 2)
                || second.codes.length < first.codes.length;
            break;
        case VisualizationType.StackedHorizontalBarChart:
        case VisualizationType.PercentHorizontalBarChart:
            autoPivot = second.codes.length < first.codes.length;
            break;
        case VisualizationType.PyramidChart:
            autoPivot = first.codes.length > 2;
            break;
        case VisualizationType.ScatterPlot:
            autoPivot = first.codes.length > 2 || first.dimension.type !== EDimensionType.Content;
            break;
        default:
            throw new Error(`Unsupported standalone chart layout: ${type}`);
    }
    const transpose = autoPivot !== (pivotRequested && canPivot(type, selected));
    return {
        rowVariableCodes: [multi[transpose ? 1 : 0].dimension.code],
        columnVariableCodes: [multi[transpose ? 0 : 1].dimension.code],
    };
};

const editorContents = (request: CubeRequest): IEditorContentsResponse => {
    const dimensions = selectedDimensions(request);
    const size = dimensions.reduce((count, { codes }) => count * codes.length, 1);
    const defaultHeader = { en: 'Population sample', fi: 'Vaestoesimerkki', sv: 'Befolkningsexempel' };
    return {
        size,
        sizeWarningLimit: 100,
        maximumSupportedSize: 1000,
        maximumHeaderLength: 120,
        headerText: size === 0 ? { en: '', fi: '', sv: '' } : {
            en: request.chartHeaderEdit?.en ?? defaultHeader.en,
            fi: request.chartHeaderEdit?.fi ?? defaultHeader.fi,
            sv: request.chartHeaderEdit?.sv ?? defaultHeader.sv,
        },
        visualizationOptions: size === 0 ? [] : visualizationOptions.map(option => {
            const allowManualPivot = canPivot(option.type, dimensions);
            return {
                ...option,
                allowManualPivot,
                allowMultiselect: option.type === VisualizationType.LineChart && dimensions.some(({ selectable }) => selectable),
                sortingOptions: getSortingOptions(option.type, dimensions, allowManualPivot),
            };
        }),
        visualizationRejectionReasons: {},
        publicationWebhookEnabled: true,
    };
};

const visualization = (request: PreviewRequest): IQueryVisualizationResponse => {
    const selected = selectedDimensions(request.query);
    if (selected.some(({ codes }) => codes.length === 0)) throw new Error('No values selected');
    const settings = request.visualizationSettings;
    const type = settings?.selectedVisualization ?? VisualizationType.LineChart;
    if (!Object.values(VisualizationType).includes(type)) throw new Error('Unknown standalone visualization');
    const layout = type === VisualizationType.Table
        ? { rowVariableCodes: settings.rowVariableCodes ?? ['Year', 'Area', 'Measure'], columnVariableCodes: settings.columnVariableCodes ?? [] }
        : chartLayout(type, selected, settings.pivotRequested ?? false);
    const selectableVariableCodes = Object.keys(request.query.variableQueries ?? {})
        .filter(code => selected.some(item => item.dimension.code === code && item.selectable));
    const requestedRows = layout.rowVariableCodes;
    const requestedColumns = layout.columnVariableCodes;
    const remaining = new Map(selected.map(item => [item.dimension.code, item]));
    const take = (codes: string[]) => codes.flatMap(code => {
        const item = remaining.get(code);
        if (!item) return [];
        remaining.delete(code);
        return [item];
    });
    const selectableDimensions = take(selectableVariableCodes);
    const rowDimensions = take(requestedRows);
    const columnDimensions = take(requestedColumns);
    const rowVariableCodes = rowDimensions.map(item => item.dimension.code);
    const columnVariableCodes = columnDimensions.map(item => item.dimension.code);
    const ordered = [...remaining.values(), ...selectableDimensions, ...rowDimensions, ...columnDimensions];
    const metaData: IQueryVisualizationResponse['metaData'] = ordered.map(({ dimension, codes }) => ({
        code: dimension.code,
        name: dimension.name,
        note: null,
        type: dimension.type === EDimensionType.Time ? EVariableType.Time
            : dimension.type === EDimensionType.Content ? EVariableType.Content
            : dimension.type === EDimensionType.Ordinal ? EVariableType.Ordinal
            : EVariableType.OtherClassificatory,
        values: codes.map(code => {
            const value = dimension.values.find(item => item.code === code);
            const content = value as IContentDimensionValue | undefined;
            const edits = request.query.variableQueries?.[dimension.code]?.valueEdits?.[code];
            return {
                code,
                name: mergeMultilingualEdit(value?.name ?? { en: code, fi: code, sv: code }, edits?.nameEdit),
                note: null,
                isSum: false,
                contentComponent: dimension.type === EDimensionType.Content ? {
                    unit: mergeMultilingualEdit(content?.unit ?? { en: 'people' }, edits?.contentComponent?.unitEdit),
                    source: mergeMultilingualEdit(
                        { en: 'Standalone sample', fi: 'Esimerkki', sv: 'Exempel' },
                        edits?.contentComponent?.sourceEdit,
                    ),
                    numberOfDecimals: content?.precision ?? 0,
                    lastUpdated: content?.lastUpdated ?? '2025-01-01T00:00:00Z',
                } : null,
            };
        }),
    }));
    const allCodes = selected.map(({ dimension }) => [
        ...dimension.values.map(value => value.code),
        ...(request.query.variableQueries?.[dimension.code]?.virtualValueDefinitions?.map(definition => definition.code) ?? []),
    ]);
    const coordinates = ordered.reduce<Record<string, string>[]>(
        (combinations, { dimension, codes }) => combinations.flatMap(combination =>
            codes.map(code => ({ ...combination, [dimension.code]: code }))),
        [{}],
    );
    const data = coordinates.map(({ Year, Area, Measure }) =>
        Measure === 'households'
            ? 900 + allCodes[0].indexOf(Year) * 35 + allCodes[1].indexOf(Area) * 110
            : 2000 + allCodes[0].indexOf(Year) * 85 + allCodes[1].indexOf(Area) * 320
    );
    const timeCodes = selected.find(item => item.dimension.type === EDimensionType.Time)?.codes ?? [];
    const firstYear = timeCodes[0];
    const annual = timeCodes.length > 0 && timeCodes.every((code, index) =>
        /^[12]\d{3}$/.test(code) && Number(code) === Number(firstYear) + index);
    return {
        tableReference,
        data,
        dataNotes: {},
        missingDataInfo: {},
        metaData,
        selectableVariableCodes,
        rowVariableCodes,
        columnVariableCodes,
        header: editorContents(request.query).headerText,
        visualizationSettings: {
            visualizationType: EVisualizationType[type],
            timeVariableIntervals: annual ? ETimeVariableInterval.Year : ETimeVariableInterval.Irregular,
            timeSeriesStartingPoint: /^[12]\d{3}$/.test(firstYear ?? '') ? `${firstYear}-01-01T00:00:00Z` : undefined,
            sorting: settings.sorting,
            cutValueAxis: settings.cutYAxis,
            showLastLabel: settings.matchXLabelsToEnd,
            defaultSelectableVariableCodes: settings.defaultSelectableVariableCodes,
            multiselectableVariableCode: settings.multiselectableVariableCode,
            showDataPoints: settings.showDataPoints,
            markerSize: settings.markerSize,
        },
    };
};

export async function handleStandaloneRequest(method: 'GET' | 'POST', url: string, body?: string): Promise<unknown> {
    if (method === 'GET') {
        if (url === 'creation/data-bases/') return rootContents;
        if (url === 'creation/data-bases/standalone') return groupContents;
        if (url === `creation/cube-meta/${tablePath.join('/')}`) return cubeMetadata;
        if (url === `creation/validate-table-metadata/${tablePath.join('/')}`) {
            return { tableHasContentDimension: true, tableHasTimeDimension: true, allDimensionsContainValues: true };
        }
        if (url.startsWith('sq/')) {
            const saved = savedQueries.get(url.slice(3));
            if (saved) return saved;
            throw new Error('Unknown standalone query');
        }
    }
    if (method === 'POST') {
        const request = JSON.parse(body ?? '{}');
        if (url === 'creation/filter-dimension') return resolveFilters(request as FilterRequest);
        if (url === 'creation/editor-contents') return editorContents(request as CubeRequest);
        if (url === 'creation/visualization') return visualization(request as PreviewRequest);
        if (url === 'sq/save' || url === 'sq/archive') {
            const save = request as SaveRequest;
            if (selectedDimensions(save.query).some(({ codes }) => codes.length === 0)) throw new Error('No values selected');
            const id = save.id && savedQueries.has(save.id) ? save.id : `standalone-${nextQueryId++}`;
            savedQueries.set(id, {
                id,
                query: structuredClone(save.query),
                settings: structuredClone(save.settings),
                draft: save.draft,
                recoveredWithChanges: false,
            });
            return { id, publicationStatus: 0 } satisfies ISaveQueryResponse;
        }
    }
    throw new Error(`Unsupported standalone request: ${method} ${url}`);
}