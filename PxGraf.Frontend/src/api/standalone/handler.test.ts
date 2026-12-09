import { handleStandaloneRequest } from './handler';
import { cubeMetadata, tableReference } from './fixture';
import { convertPxGrafResponseToView, IQueryVisualizationResponse } from '@statisticsfinland/pxvisualizer';
import { FilterType } from 'types/query';
import { IEditorContentsResponse } from 'types/editorContentsResponse';
import { EDimensionType } from 'types/cubeMeta';
import { VisualizationType } from 'types/visualizationType';
import { getVisualizationSettingVisibility } from 'utils/editorHelpers';

const query = {
    tableReference,
    variableQueries: {
        Year: { valueFilter: { type: FilterType.All }, selectable: false, virtualValueDefinitions: [], valueEdits: {} },
        Area: { valueFilter: { type: FilterType.Item, query: ['north', 'south'] }, selectable: false, virtualValueDefinitions: [], valueEdits: {} },
        Measure: { valueFilter: { type: FilterType.Item, query: ['population'] }, selectable: false, virtualValueDefinitions: [], valueEdits: {} },
    },
};

describe('standalone API', () => {
    it('opens the sample hierarchy and rejects unknown tables', async () => {
        const root = await handleStandaloneRequest('GET', 'creation/data-bases/');
        expect(root).toHaveProperty('headers.0.code', 'standalone');
        const group = await handleStandaloneRequest('GET', 'creation/data-bases/standalone');
        expect(group).toHaveProperty('files.0.fileName', 'sample.px');
        expect(await handleStandaloneRequest('GET', 'creation/cube-meta/standalone/sample.px')).toEqual(cubeMetadata);
        expect(await handleStandaloneRequest('GET', 'creation/validate-table-metadata/standalone/sample.px')).toHaveProperty('tableHasTimeDimension', true);
        await expect(handleStandaloneRequest('GET', 'creation/cube-meta/unknown.px')).rejects.toThrow('Unsupported standalone request');
    });

    it('resolves filters and virtual codes from the request', async () => {
        const result = await handleStandaloneRequest('POST', 'creation/filter-dimension', JSON.stringify({
            tableReference,
            filters: { Year: { type: FilterType.Top, query: 2 }, Area: { type: FilterType.Item, query: ['south', 'total'] } },
            virtualValueDefinitions: { Area: ['total'] },
        }));
        expect(result).toEqual({ Year: ['2023', '2024'], Area: ['south', 'total'], Measure: ['population', 'households'] });
    });

    it.each([
        [0, []],
        [-1, []],
        [1, ['2024']],
        [3, ['2022', '2023', '2024']],
        [5, ['2022', '2023', '2024']],
    ])('selects the last %i values with a top filter', async (count, expected) => {
        const result = await handleStandaloneRequest('POST', 'creation/filter-dimension', JSON.stringify({
            tableReference, filters: { Year: { type: FilterType.Top, query: count } },
        }));
        expect(result).toHaveProperty('Year', expected);
    });

    it('includes virtual values in top filter ordering', async () => {
        const result = await handleStandaloneRequest('POST', 'creation/filter-dimension', JSON.stringify({
            tableReference,
            filters: { Year: { type: FilterType.Top, query: 2 } },
            virtualValueDefinitions: { Year: ['virtual'] },
        }));
        expect(result).toHaveProperty('Year', ['2024', 'virtual']);
    });

    it.each([
        ['2023', ['2023', '2024']],
        ['missing', []],
    ])('selects values from %s only when the code exists', async (code, expected) => {
        const result = await handleStandaloneRequest('POST', 'creation/filter-dimension', JSON.stringify({
            tableReference, filters: { Year: { type: FilterType.From, query: code } },
        }));
        expect(result).toHaveProperty('Year', expected);
    });

    it.each([
        ['or', ['north']],
        ['North', []],
        ['NORTH', []],
        ['[invalid', []],
    ])('matches regex %s against case-sensitive codes only', async (pattern, expected) => {
        const result = await handleStandaloneRequest('POST', 'creation/filter-dimension', JSON.stringify({
            tableReference, filters: { Area: { type: FilterType.Regex, query: pattern } },
        }));
        expect(result).toHaveProperty('Area', expected);
    });

    it('uses the top filter ordering in previews', async () => {
        const topYears = {
            ...query,
            variableQueries: { ...query.variableQueries, Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Top, query: 2 } } },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: topYears, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        }));
        expect(preview).toHaveProperty('metaData.0.values', [
            expect.objectContaining({ code: '2023' }),
            expect.objectContaining({ code: '2024' }),
        ]);
        expect(preview).toHaveProperty('data', [2085, 2405, 2170, 2490]);
    });

    it('returns coherent editor options and preview data for the selected values', async () => {
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(query));
        expect(contents).toMatchObject({ size: 6, publicationWebhookEnabled: true });
        expect(contents).toHaveProperty('visualizationOptions');

        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table, rowVariableCodes: ['Year', 'Area', 'Measure'] },
        }));
        expect(preview).toMatchObject({
            tableReference,
            data: [2000, 2320, 2085, 2405, 2170, 2490],
            rowVariableCodes: ['Year', 'Area', 'Measure'],
            columnVariableCodes: [],
            visualizationSettings: { visualizationType: VisualizationType.Table },
        });
        expect(preview).toHaveProperty('metaData.0.values.2.code', '2024');
        expect(preview).toHaveProperty('metaData.2.values.0.contentComponent.unit.en', 'people');
    });

    it('only enables chart controls supported by the production API', async () => {
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(query));
        const options = (contents as IEditorContentsResponse).visualizationOptions;

        expect(options.find(option => option.type === VisualizationType.LineChart)).toMatchObject({
            allowMultiselect: false, allowShowingDataPoints: false,
        });
        expect(options.find(option => option.type === VisualizationType.Table)).toMatchObject({
            allowMultiselect: false, allowShowingDataPoints: false,
        });
        expect(options.find(option => option.type === VisualizationType.VerticalBarChart)).toMatchObject({
            allowMultiselect: false, allowShowingDataPoints: true,
        });
        expect(options.find(option => option.type === VisualizationType.ScatterPlot)).toMatchObject({
            allowMultiselect: false, allowShowingDataPoints: false,
        });
    });

    it('enables line-chart multiselect when a dimension is selectable', async () => {
        const selectableQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Area: { ...query.variableQueries.Area, selectable: true },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(selectableQuery));
        const options = (contents as IEditorContentsResponse).visualizationOptions;

        expect(options.find(option => option.type === VisualizationType.LineChart)).toHaveProperty('allowMultiselect', true);
    });

    it.each([
        [{ fi: 'Muokattu otsikko' }, { en: 'Population sample', fi: 'Muokattu otsikko', sv: 'Befolkningsexempel' }],
        [{ fi: '' }, { en: 'Population sample', fi: '', sv: 'Befolkningsexempel' }],
        [{ fi: undefined, sv: 'Redigerad rubrik' }, { en: 'Population sample', fi: 'Vaestoesimerkki', sv: 'Redigerad rubrik' }],
    ])('merges header edits for editor contents and preview', async (chartHeaderEdit, expected) => {
        const editedQuery = { ...query, chartHeaderEdit };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(editedQuery));
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: editedQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        }));

        expect(contents).toHaveProperty('headerText', expected);
        expect(preview).toHaveProperty('header', expected);
    });

    it.each([true, false])('maps preview settings to renderer fields when flags are %s', async flag => {
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query,
            language: 'en',
            visualizationSettings: {
                selectedVisualization: VisualizationType.Table,
                cutYAxis: flag,
                matchXLabelsToEnd: flag,
                defaultSelectableVariableCodes: { Area: ['south'] },
                multiselectableVariableCode: 'Area',
            },
        })) as IQueryVisualizationResponse;

        expect(preview.visualizationSettings).toMatchObject({
            cutValueAxis: flag,
            showLastLabel: flag,
            defaultSelectableVariableCodes: { Area: ['south'] },
            multiselectableVariableCode: 'Area',
        });
        expect(preview.visualizationSettings).not.toHaveProperty('cutYAxis');
    });

    it('merges partial multilingual name, unit, and source edits with the sample metadata', async () => {
        const editedQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Measure: {
                    ...query.variableQueries.Measure,
                    valueEdits: {
                        population: {
                            nameEdit: { fi: 'Muokattu vaesto' },
                            contentComponent: {
                                unitEdit: { fi: 'Muokattu yksikko' },
                                sourceEdit: { fi: 'Muokattu lahde' },
                            },
                        },
                    },
                },
            },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: editedQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        })) as IQueryVisualizationResponse;
        const measure = preview.metaData.find(dimension => dimension.code === 'Measure');

        expect(measure?.values[0]).toMatchObject({
            name: { en: 'Population', fi: 'Muokattu vaesto', sv: 'Befolkning' },
            contentComponent: {
                unit: { en: 'people', fi: 'Muokattu yksikko', sv: 'personer' },
                source: { en: 'Standalone sample', fi: 'Muokattu lahde', sv: 'Exempel' },
            },
        });
    });

    it('keeps virtual unit edits for languages absent from the sample base unit', async () => {
        const editedQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Measure: {
                    ...query.variableQueries.Measure,
                    valueFilter: { type: FilterType.Item, query: ['virtualMeasure'] },
                    virtualValueDefinitions: [{ type: 'sum', code: 'virtualMeasure', operandCodes: ['population'] }],
                    valueEdits: {
                        virtualMeasure: {
                            contentComponent: { unitEdit: { en: '', fi: 'virtuaaliyksikot' } },
                        },
                    },
                },
            },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: editedQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        })) as IQueryVisualizationResponse;
        const measure = preview.metaData.find(dimension => dimension.code === 'Measure');

        expect(measure?.values[0].contentComponent?.unit).toEqual({ en: 'people', fi: 'virtuaaliyksikot' });
    });

    it('uses backend sorting codes for sortable visualizations', async () => {
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(query)) as IEditorContentsResponse;
        const option = contents.visualizationOptions.find(item => item.type === VisualizationType.GroupHorizontalBarChart);
        expect(option?.sortingOptions.default.map(item => item.code)).toEqual(['north', 'south', 'sum', 'no_sorting', 'reversed']);
        expect(option?.sortingOptions.pivoted).toEqual([]);
    });

    it.each([
        [VisualizationType.HorizontalBarChart, ['descending', 'ascending', 'no_sorting', 'reversed']],
        [VisualizationType.PieChart, ['descending', 'ascending', 'no_sorting']],
    ])('uses the backend sorting choices for %s', async (type, expectedCodes) => {
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(query)) as IEditorContentsResponse;
        const option = contents.visualizationOptions.find(item => item.type === type);

        expect(option?.sortingOptions.default.map(item => item.code)).toEqual(expectedCodes);
        expect(option?.sortingOptions.pivoted).toEqual([]);
    });

    it.each([
        VisualizationType.GroupHorizontalBarChart,
        VisualizationType.StackedHorizontalBarChart,
        VisualizationType.PercentHorizontalBarChart,
    ])('provides sort choices for each %s pivot layout', async type => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: ['2022'] } },
                Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.All } },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        const option = contents.visualizationOptions.find(item => item.type === type);

        expect(option?.sortingOptions.default.map(item => item.code)).toEqual(['population', 'households', 'sum', 'no_sorting', 'reversed']);
        expect(option?.sortingOptions.pivoted.map(item => item.code)).toEqual(['north', 'south', 'east', 'sum', 'no_sorting', 'reversed']);
    });

    it('uses time as the line chart column and groups the data by area', async () => {
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.LineChart },
        })) as IQueryVisualizationResponse;
        expect(preview).toMatchObject({
            rowVariableCodes: ['Area'], columnVariableCodes: ['Year'],
            metaData: [{ code: 'Measure' }, { code: 'Area' }, { code: 'Year' }],
            data: [2000, 2085, 2170, 2320, 2405, 2490],
        });
        expect(convertPxGrafResponseToView(preview, {}).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2000, 2085, 2170], [2320, 2405, 2490]]);
    });

    it.each([
        [['2023', '2024'], 'Year', '2023-01-01T00:00:00Z'],
        [['2022', '2024'], 'Irregular', '2022-01-01T00:00:00Z'],
    ])('derives line chart time settings from selected years %s', async (years, interval, startingPoint) => {
        const chartQuery = {
            ...query,
            variableQueries: { ...query.variableQueries, Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: years } } },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.LineChart },
        }));
        expect(preview).toMatchObject({ visualizationSettings: { timeVariableIntervals: interval, timeSeriesStartingPoint: startingPoint } });
    });

    it('uses the largest ordinal dimension when the line chart has no multivalue time dimension', async () => {
        const [year, area] = cubeMetadata.dimensions;
        const yearType = year.type;
        const areaType = area.type;
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Top, query: 2 } },
                Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.All } },
            },
        };
        try {
            year.type = EDimensionType.Ordinal;
            area.type = EDimensionType.Ordinal;
            const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
                query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.LineChart },
            }));
            expect(preview).toMatchObject({
                rowVariableCodes: ['Year'], columnVariableCodes: ['Area'],
                metaData: [{ code: 'Measure' }, { code: 'Year', type: 'P' }, { code: 'Area', type: 'P' }],
            });
        } finally {
            year.type = yearType;
            area.type = areaType;
        }
    });

    it.each([VisualizationType.VerticalBarChart, VisualizationType.HorizontalBarChart, VisualizationType.PieChart])(
        'uses the non-selectable multivalue dimension as the %s column', async type => {
            const chartQuery = {
                ...query,
                variableQueries: { ...query.variableQueries, Area: { ...query.variableQueries.Area, selectable: true } },
            };
            const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
                query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: type },
            })) as IQueryVisualizationResponse;
            expect(preview).toMatchObject({
                selectableVariableCodes: ['Area'], rowVariableCodes: [], columnVariableCodes: ['Year'],
                metaData: [{ code: 'Measure' }, { code: 'Area' }, { code: 'Year' }],
                data: [2000, 2085, 2170, 2320, 2405, 2490],
            });
            expect(convertPxGrafResponseToView(preview, { Area: ['south'] }).series[0].series.map(cell => cell.value))
                .toEqual([2320, 2405, 2490]);
        },
    );

    it.each([
        [2, ['Year'], ['Area'], [2085, 2405, 2170, 2490]],
        [3, ['Area'], ['Year'], [2000, 2085, 2170, 2320, 2405, 2490]],
    ])('chooses the pyramid axis from the first dimension with %i values', async (count, rows, columns, data) => {
        const chartQuery = {
            ...query,
            variableQueries: { ...query.variableQueries, Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Top, query: count } } },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.PyramidChart, pivotRequested: true },
        }));
        expect(preview).toMatchObject({ rowVariableCodes: rows, columnVariableCodes: columns, data });
    });

    it('uses the backend scatter plot autopivot rule and ignores manual pivot', async () => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.Item, query: ['north'] } },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.ScatterPlot, pivotRequested: true },
        }));
        expect(preview).toMatchObject({
            rowVariableCodes: ['Measure'], columnVariableCodes: ['Year'],
            metaData: [{ code: 'Area' }, { code: 'Measure' }, { code: 'Year' }],
            data: [2000, 2085, 2170, 900, 935, 970],
        });
    });

    it('rejects chart layouts without the required multivalue dimensions', async () => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, selectable: true },
                Area: { ...query.variableQueries.Area, selectable: true },
            },
        };
        for (const type of [VisualizationType.LineChart, VisualizationType.PieChart, VisualizationType.PyramidChart]) {
            await expect(handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
                query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: type },
            }))).rejects.toThrow('requires');
        }
        await expect(handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.PieChart },
        }))).rejects.toThrow('requires one non-selectable multivalue dimension');
    });

    it('exposes pivot only for chart types allowed by the selected dimensions', async () => {
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(query)) as IEditorContentsResponse;
        const visibility = (type: VisualizationType) => {
            const option = contents.visualizationOptions.find(item => item.type === type);
            if (!option) throw new Error(`Missing ${type} option`);
            return getVisualizationSettingVisibility(type, cubeMetadata.dimensions, query.variableQueries, option, {}).showPivot;
        };
        expect(visibility(VisualizationType.GroupVerticalBarChart)).toBe(true);
        expect(visibility(VisualizationType.StackedHorizontalBarChart)).toBe(true);
        expect(visibility(VisualizationType.GroupHorizontalBarChart)).toBe(false);
        expect(visibility(VisualizationType.StackedVerticalBarChart)).toBe(false);
        expect(visibility(VisualizationType.LineChart)).toBe(false);
    });

    it.each([
        VisualizationType.GroupVerticalBarChart,
        VisualizationType.StackedVerticalBarChart,
        VisualizationType.PercentVerticalBarChart,
        VisualizationType.GroupHorizontalBarChart,
        VisualizationType.StackedHorizontalBarChart,
        VisualizationType.PercentHorizontalBarChart,
    ])('pivots the %s layout and data in metadata order', async type => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: ['2022'] } },
                Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.All } },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        expect(contents.visualizationOptions.find(option => option.type === type)?.allowManualPivot).toBe(true);
        const preview = (pivotRequested: boolean) => handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: type, pivotRequested },
        }));
        const normal = await preview(false);
        const pivoted = await preview(true);
        expect(normal).toMatchObject({
            rowVariableCodes: ['Measure'], columnVariableCodes: ['Area'],
            metaData: [{ code: 'Year' }, { code: 'Measure' }, { code: 'Area' }],
            data: [2000, 2320, 2640, 900, 1010, 1120],
        });
        expect(pivoted).toMatchObject({
            rowVariableCodes: ['Area'], columnVariableCodes: ['Measure'],
            metaData: [{ code: 'Year' }, { code: 'Area' }, { code: 'Measure' }],
            data: [2000, 900, 2320, 1010, 2640, 1120],
        });
    });

    it('respects automatic pivoting and ignores disallowed manual pivot requests', async () => {
        const preview = (type: VisualizationType, pivotRequested: boolean) => handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query, language: 'en', visualizationSettings: { selectedVisualization: type, pivotRequested },
        }));
        const normal = await preview(VisualizationType.GroupVerticalBarChart, false) as IQueryVisualizationResponse;
        const pivoted = await preview(VisualizationType.GroupVerticalBarChart, true) as IQueryVisualizationResponse;
        expect(normal).toMatchObject({
            rowVariableCodes: ['Area'], columnVariableCodes: ['Year'],
            metaData: [{ code: 'Measure' }, { code: 'Area' }, { code: 'Year' }],
            data: [2000, 2085, 2170, 2320, 2405, 2490],
        });
        expect(pivoted).toMatchObject({
            rowVariableCodes: ['Year'], columnVariableCodes: ['Area'],
            data: [2000, 2320, 2085, 2405, 2170, 2490],
        });
        expect(await preview(VisualizationType.GroupHorizontalBarChart, true))
            .toEqual(await preview(VisualizationType.GroupHorizontalBarChart, false));
        expect(convertPxGrafResponseToView(normal, {}).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2000, 2085, 2170], [2320, 2405, 2490]]);
        expect(convertPxGrafResponseToView(pivoted, {}).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2000, 2320], [2085, 2405], [2170, 2490]]);
    });

    it('pivots from the original dimension order when automatic pivoting is not needed', async () => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: ['2022'] } },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const preview = (pivotRequested: boolean) => handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.GroupVerticalBarChart, pivotRequested },
        }));
        expect(await preview(false)).toMatchObject({
            rowVariableCodes: ['Area'], columnVariableCodes: ['Measure'],
            data: [2000, 900, 2320, 1010],
        });
        expect(await preview(true)).toMatchObject({
            rowVariableCodes: ['Measure'], columnVariableCodes: ['Area'],
            data: [2000, 2320, 900, 1010],
        });
    });

    it('disables pivot when a selectable leaves fewer than two multivalue dimensions', async () => {
        const chartQuery = {
            ...query,
            variableQueries: { ...query.variableQueries, Area: { ...query.variableQueries.Area, selectable: true } },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        expect(contents.visualizationOptions.find(option => option.type === VisualizationType.GroupVerticalBarChart)?.allowManualPivot).toBe(false);
    });

    it('honors chart-specific limits for virtual values', async () => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: ['2022'] } },
                Area: {
                    ...query.variableQueries.Area, valueFilter: { type: FilterType.All },
                    virtualValueDefinitions: [
                        { type: 'sum', code: 'v1', operandCodes: ['north'] },
                        { type: 'sum', code: 'v2', operandCodes: ['south'] },
                    ],
                },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        expect(contents.visualizationOptions.find(option => option.type === VisualizationType.GroupVerticalBarChart)?.allowManualPivot).toBe(false);
        expect(contents.visualizationOptions.find(option => option.type === VisualizationType.StackedHorizontalBarChart)?.allowManualPivot).toBe(true);
    });

    it.each([
        [6, true],
        [7, false],
    ])('allows stacked-chart pivoting with %i virtual values only below ten total values', async (virtualValueCount, expected) => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, valueFilter: { type: FilterType.Item, query: ['2022'] } },
                Area: {
                    ...query.variableQueries.Area,
                    valueFilter: { type: FilterType.All },
                    virtualValueDefinitions: Array.from({ length: virtualValueCount }, (_, index) => ({
                        type: 'sum', code: `virtual-${index}`, operandCodes: ['north'],
                    })),
                },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        expect(contents.visualizationOptions.find(option => option.type === VisualizationType.StackedHorizontalBarChart)?.allowManualPivot).toBe(expected);
    });

    it('keeps selectable dimensions outside the pivot and groups their data', async () => {
        const chartQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, selectable: true },
                Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.All } },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(chartQuery)) as IEditorContentsResponse;
        expect(contents.visualizationOptions.find(option => option.type === VisualizationType.GroupHorizontalBarChart)?.allowManualPivot).toBe(true);
        const result = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: chartQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.GroupHorizontalBarChart, pivotRequested: false },
        })) as IQueryVisualizationResponse;
        expect(result).toMatchObject({
            selectableVariableCodes: ['Year'],
            rowVariableCodes: ['Measure'], columnVariableCodes: ['Area'],
            metaData: [{ code: 'Year' }, { code: 'Measure' }, { code: 'Area' }],
            data: [2000, 2320, 2640, 900, 1010, 1120, 2085, 2405, 2725, 935, 1045, 1155, 2170, 2490, 2810, 970, 1080, 1190],
        });
        expect(convertPxGrafResponseToView(result, { Year: ['2023'] }).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2085, 2405, 2725], [935, 1045, 1155]]);
    });

    it('orders table metadata and data according to explicit axes', async () => {
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query, language: 'en', visualizationSettings: {
                selectedVisualization: VisualizationType.Table,
                rowVariableCodes: ['Area'],
                columnVariableCodes: ['Year', 'Measure'],
            },
        })) as IQueryVisualizationResponse;
        expect(preview).toMatchObject({
            rowVariableCodes: ['Area'], columnVariableCodes: ['Year', 'Measure'],
            metaData: [{ code: 'Area' }, { code: 'Year' }, { code: 'Measure' }],
            data: [2000, 2085, 2170, 2320, 2405, 2490],
        });
        expect(convertPxGrafResponseToView(preview, {}).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2000, 2085, 2170], [2320, 2405, 2490]]);
    });

    it('respects axis order and gives selectable dimensions precedence in table layouts', async () => {
        const tableQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Year: { ...query.variableQueries.Year, selectable: true },
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: tableQuery, language: 'en', visualizationSettings: {
                selectedVisualization: VisualizationType.Table,
                rowVariableCodes: ['Year', 'Measure', 'Area'],
                columnVariableCodes: ['Area', 'Year'],
            },
        })) as IQueryVisualizationResponse;
        expect(preview).toMatchObject({
            selectableVariableCodes: ['Year'],
            rowVariableCodes: ['Measure', 'Area'], columnVariableCodes: [],
            metaData: [{ code: 'Year' }, { code: 'Measure' }, { code: 'Area' }],
            data: [2000, 2320, 900, 1010, 2085, 2405, 935, 1045, 2170, 2490, 970, 1080],
        });
        expect(convertPxGrafResponseToView(preview, { Year: ['2023'] }).series.map(series => series.series.map(cell => cell.value)))
            .toEqual([[2085], [2405], [935], [1045]]);
    });

    it('uses the requested column order while keeping unassigned dimensions first', async () => {
        const tableQuery = {
            ...query,
            variableQueries: {
                ...query.variableQueries,
                Measure: { ...query.variableQueries.Measure, valueFilter: { type: FilterType.All } },
            },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: tableQuery, language: 'en', visualizationSettings: {
                selectedVisualization: VisualizationType.Table,
                rowVariableCodes: [],
                columnVariableCodes: ['Measure', 'Year'],
            },
        }));
        expect(preview).toMatchObject({
            rowVariableCodes: [], columnVariableCodes: ['Measure', 'Year'],
            metaData: [{ code: 'Area' }, { code: 'Measure' }, { code: 'Year' }],
            data: [2000, 2085, 2170, 900, 935, 970, 2320, 2405, 2490, 1010, 1045, 1080],
        });
    });

    it('keeps sample values stable when other values are filtered out', async () => {
        const southOnly = {
            ...query,
            variableQueries: { ...query.variableQueries, Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.Item, query: ['south'] } } },
        };
        const preview = await handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: southOnly, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        }));
        expect(preview).toHaveProperty('data', [2320, 2405, 2490]);
    });

    it('does not preview or save a query with an empty dimension', async () => {
        const emptyQuery = {
            ...query,
            variableQueries: { ...query.variableQueries, Area: { ...query.variableQueries.Area, valueFilter: { type: FilterType.Item, query: [] } } },
        };
        const contents = await handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify(emptyQuery));
        expect(contents).toMatchObject({ size: 0, visualizationOptions: [] });
        await expect(handleStandaloneRequest('POST', 'creation/visualization', JSON.stringify({
            query: emptyQuery, language: 'en', visualizationSettings: { selectedVisualization: VisualizationType.Table },
        }))).rejects.toThrow('No values selected');
        await expect(handleStandaloneRequest('POST', 'sq/save', JSON.stringify({
            query: emptyQuery, settings: { selectedVisualization: VisualizationType.Table }, id: '', draft: true,
        }))).rejects.toThrow('No values selected');
    });

    it('saves, reloads and archives an editable draft without persistence', async () => {
        const settings = { selectedVisualization: VisualizationType.LineChart, showDataPoints: true };
        const saved = await handleStandaloneRequest('POST', 'sq/save', JSON.stringify({ query, settings, id: '', draft: true })) as { id: string };
        const loaded = await handleStandaloneRequest('GET', `sq/${saved.id}`);
        expect(loaded).toMatchObject({ id: saved.id, draft: true, recoveredWithChanges: false, query, settings });

        const archived = await handleStandaloneRequest('POST', 'sq/archive', JSON.stringify({ query, settings, id: saved.id, draft: false }));
        expect(archived).toHaveProperty('id', saved.id);
        expect(await handleStandaloneRequest('GET', `sq/${saved.id}`)).toHaveProperty('draft', false);
        await expect(handleStandaloneRequest('GET', 'sq/unknown')).rejects.toThrow('Unknown standalone query');
    });

    it('fails closed on unsupported paths and table references', async () => {
        await expect(handleStandaloneRequest('POST', 'creation/unsupported', '{}')).rejects.toThrow('Unsupported standalone request');
        await expect(handleStandaloneRequest('POST', 'creation/editor-contents', JSON.stringify({ ...query, tableReference: { name: 'missing.px', hierarchy: [] } }))).rejects.toThrow('Unknown standalone table');
    });
});