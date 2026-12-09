using NUnit.Framework;
using Px.Utils.Language;
using Px.Utils.Models;
using Px.Utils.Models.Data.DataValue;
using Px.Utils.Models.Metadata;
using Px.Utils.Models.Metadata.Dimensions;
using Px.Utils.Models.Metadata.Enums;
using PxGraf.ChartTypeSelection.ChartSpecificLimits;
using PxGraf.ChartTypeSelection.JsonObjects;
using PxGraf.ChartTypeSelection;
using PxGraf.Enums;
using PxGraf.Models.Metadata;
using PxGraf.Models.Queries;
using System.Collections.Generic;
using System.Linq;
using TimeInterval = Px.Utils.Models.Metadata.Enums.TimeDimensionInterval;

namespace UnitTests.ChartTypeSelectionTests
{
    [TestFixture]
    public class LineChartTests
    {
        private ChartSelectionLimits Limits { get; set; }

        [OneTimeSetUp]
        public void SetupChartSelectionLimits()
        {
            Limits = new ChartSelectionLimits();
        }

        /// <summary>
        /// Case: No variable
        /// Result: TimeOrProgressiveRequired
        /// </summary>
        [Test]
        public void NoData_TimeOrProgressiveRequired()
        {
            List<DimensionParameters> dimension = [];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);

            Assert.That(check.CheckValidity(input)[0].Reason, Is.EqualTo(RejectionReason.TimeOrProgressiveRequired));
        }

        /// <summary>
        /// Case: Valid with a time variable
        /// Result: Pass
        /// </summary>
        [Test]
        public void ValidWithTime_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 2),
                new DimensionParameters(DimensionType.Content, 1),
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        [Test]
        public void ContinuousSelectionFromIrregularTimeMetadata_AllowsLineChart()
        {
            (MatrixQuery query, Matrix<DecimalDataValue> matrix) = BuildTimeSelection(
                ["2010", "2011", "2013", "2014", "2015"], TimeInterval.Irregular,
                new ItemFilter(["2013", "2014", "2015"]));

            Assert.That(ChartTypeSelector.Selector.GetValidChartTypes(query, matrix), Does.Contain(VisualizationType.LineChart));
        }

        private static IEnumerable<TestCaseData> TimeSelectionCases()
        {
            string[] irregularYears = ["2010", "2011", "2013", "2014", "2015"];
            yield return new TestCaseData(irregularYears, TimeInterval.Irregular, new TopFilter(3), false).SetName("TopFilterSelectsContinuousYears");
            yield return new TestCaseData(irregularYears, TimeInterval.Irregular, new FromFilter("2013"), false).SetName("FromFilterSelectsContinuousYears");
            yield return new TestCaseData(irregularYears, TimeInterval.Irregular, new AllFilter(), true).SetName("AllFilterRetainsGap");
            yield return new TestCaseData(irregularYears, TimeInterval.Irregular, new ItemFilter(["2011", "2013", "2014"]), true).SetName("SelectionSpanningMetadataGapIsIrregular");
            yield return new TestCaseData(new[] { "2010", "2011", "2012", "2013" }, TimeInterval.Year, new ItemFilter(["2010", "2012", "2013"]), true).SetName("GapInSelectionFromRegularMetadataIsIrregular");
            yield return new TestCaseData(new[] { "2013M01", "2013M03", "2013M04", "2013M05" }, TimeInterval.Irregular, new TopFilter(3), false).SetName("ContinuousMonthsFromIrregularMetadata");
            yield return new TestCaseData(new[] { "unknown1", "unknown2" }, TimeInterval.Irregular, new AllFilter(), true).SetName("UnrecognizedTimeCodesRemainIrregular");
        }

        [TestCaseSource(nameof(TimeSelectionCases))]
        public void TimeRegularityReflectsSelectedValues(string[] codes, TimeInterval interval, IValueFilter filter, bool irregular)
        {
            (MatrixQuery query, Matrix<DecimalDataValue> matrix) = BuildTimeSelection(codes, interval, filter);
            VisualizationTypeSelectionObject input = VisualizationTypeSelectionObject.FromQueryAndMatrix(query, matrix);
            Assert.That(input.Dimensions.Single(d => d.Type == DimensionType.Time).IsIrregular, Is.EqualTo(irregular));

            var reasons = ChartTypeSelector.Selector.GetRejectionReasons(query, matrix)[VisualizationType.LineChart];
            if (irregular)
                Assert.That(reasons.Select(reason => reason.Reason), Does.Contain(RejectionReason.IrregularTimeNotAllowed));
            else
                Assert.That(reasons, Is.Empty);
        }

        private static (MatrixQuery, Matrix<DecimalDataValue>) BuildTimeSelection(string[] codes, TimeInterval interval, IValueFilter filter)
        {
            List<DimensionParameters> dimensions =
            [
                new(DimensionType.Time, codes.Length),
                new(DimensionType.Content, 1)
            ];
            MatrixQuery query = TestDataCubeBuilder.BuildTestCubeQuery(dimensions);
            query.DimensionQueries["variable-0"].ValueFilter = filter;

            MultilanguageString name = new("fi", "Time");
            TimeDimension time = new("variable-0", name, [],
                [.. codes.Select(code => new DimensionValue(code, name))], interval);
            Dimension content = TestDataCubeBuilder.BuildTestDimension("variable-1", dimensions[1], ["fi"]);
            MatrixMetadata completeMetadata = new("fi", ["fi"], [time, content], []);
            IReadOnlyMatrixMetadata selectedMetadata = completeMetadata.FilterDimensionValues(query);
            Matrix<DecimalDataValue> matrix = new(selectedMetadata,
                TestDataCubeBuilder.BuildTestMatrix([new(DimensionType.Time, selectedMetadata.Dimensions[0].Values.Count), dimensions[1]]).Data);
            return (query, matrix);
        }

        /// <summary>
        /// Case: Valid with a time variable
        /// Result: Pass
        /// </summary>
        [Test]
        public void ValidWithTimeAndContent_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 10),
                new DimensionParameters(DimensionType.Content, 1)
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Valid with a time variable
        /// Result: Pass
        /// </summary>
        [Test]
        public void ValidWithTimeContentAndOther_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 10),
                new DimensionParameters(DimensionType.Unknown, 4),
                new DimensionParameters(DimensionType.Content, 1)
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Valid with a progressive variable
        /// Result: Pass
        /// </summary>
        [Test]
        public void ValidWithProgressive_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 2),
                new DimensionParameters(DimensionType.Content, 1),
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Multiselect has 1000 values selected
        /// Result: FirstMultiselectOverMax
        /// </summary>
        [Test]
        public void FirstMultiselectHAs1000_FirstMultiselectOverMax()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 1000)
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);

            Assert.That(check.CheckValidity(input)[0].Reason, Is.EqualTo(RejectionReason.FirstMultiselectOverMax));
        }

        /// <summary>
        /// Case: Multiselects have 4 and 5 values selected, which gives a product of 20
        /// Result: MultiselectProductOverMax
        /// </summary>
        [Test]
        public void LargeMultiselectProduct_MultiselectProductOverMax()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 6),
                new DimensionParameters(DimensionType.Unknown, 4),
                new DimensionParameters(DimensionType.Time, 5)
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);

            Assert.That(check.CheckValidity(input)[0].Reason, Is.EqualTo(RejectionReason.MultiselectProductOverMax));
        }

        /// <summary>
        /// Case: One multiselect variable with valid values but without content
        /// Result: ContentRequired
        /// </summary>
        [Test]
        public void ProgressiveAndTime_ContentRequired()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 1),
                new DimensionParameters(DimensionType.Time, 6)
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);

            Assert.That(check.CheckValidity(input)[0].Reason, Is.EqualTo(RejectionReason.ContentRequired));
        }

        /// <summary>
        /// Case: One multiselect variable with valid values
        /// Result: Pass
        /// </summary>
        [Test]
        public void ProgressiveAndTime_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 1),
                new DimensionParameters(DimensionType.Time, 6),
                new DimensionParameters(DimensionType.Content, 1),
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Time variable with multiple values and selectable content variable with multiple values
        /// Result: Pass
        /// </summary>
        [Test]
        public void TimeAndSelectableContent_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 1),
                new DimensionParameters(DimensionType.Time, 15),
                new DimensionParameters(DimensionType.Content, 5) { Selectable = true },
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Ordinal variable with multiple values, nominal variable with 4 values and a content variable with 1 value
        /// Result: Pass
        /// </summary>
        [Test]
        public void LargeOrdinalAndNominal_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Ordinal, 25),
                new DimensionParameters(DimensionType.Other, 4),
                new DimensionParameters(DimensionType.Content, 1),
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);

            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();

            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Time variable with multiple irregular values, nominal dimension with 2 values and a content dimension with 1 value
        /// Result: IrregularTimeNotAllowed
        /// </summary>
        [Test]
        public void IrregularTime_IrregularTimeNotAllowed()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 10) { Irregular = true },
                new DimensionParameters(DimensionType.Other, 2),
                new DimensionParameters(DimensionType.Content, 1),
            ];

            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);

            Assert.That(check.CheckValidity(input)[0].Reason, Is.EqualTo(RejectionReason.IrregularTimeNotAllowed));
        }

        /// <summary>
        /// Case: Selectable time variable with multiple irregular values, ordinal dimension with multiple values and a content dimension with 1 value
        /// Result: Pass
        /// </summary>
        [Test]
        public void SelectableIrregularTimeAndMultivalueOrdinal_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 10) { Irregular = true, Selectable = true },
                new DimensionParameters(DimensionType.Ordinal, 5),
                new DimensionParameters(DimensionType.Content, 1),
            ];
            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);
            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();
            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }

        /// <summary>
        /// Case: Time variable with 1 value, ordinal dimension with multiple values and a content dimension with 1 value
        /// Result: Pass
        /// </summary>
        [Test]
        public void SizeOneTimeVariableAndMultivalueOrdinal_Pass()
        {
            List<DimensionParameters> dimension =
            [
                new DimensionParameters(DimensionType.Time, 1),
                new DimensionParameters(DimensionType.Ordinal, 5),
                new DimensionParameters(DimensionType.Content, 1),
            ];
            VisualizationTypeSelectionObject input = TestDataCubeBuilder.BuildTestVisualizationTypeSelectionObject(dimension);
            LineChartCheck check = new(Limits.LineChartLimits);
            List<ChartRejectionInfo> reasons = check.CheckValidity(input);
            string msg = "Ok";
            if (reasons.Count > 0) msg = reasons[0].ToString();
            Assert.That(reasons.Count, Is.EqualTo(0), msg);
        }
    }
}
