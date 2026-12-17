export default Object.freeze({id:'conditional-field',name:'條件式欄位顯示',version:'1.0.0',
  purpose:'依目前欄位值及可設定的 AND／OR 條件，即時控制既有表單欄位容器的顯示；隱藏時保留值。',
  dependencies:['現代瀏覽器：ES 模組；無框架、資料庫或其他元件相依'],
  configuration:{form:'既有 HTMLFormElement',fields:'以欄位識別碼為鍵：{type,element?,container?,valueType?,getValue?}；未指定 element 時以表單 name 查找。每個目標必須提供自己的 container。',
    types:'text、number、boolean（勾選框）、date（YYYY-MM-DD）、dropdown、radio、multiple（多選下拉或勾選群組）；dropdown/radio/multiple 可用 valueType 指定值型別。',
    rules:'[{target,when:{field,op,value}}]；可巢狀組合 {all:[...]}（AND）、{any:[...]}（OR）。不接受程式碼字串。',
    operators:'eq、ne、gt、ge、lt、le、contains、in、between、is_null、is_not_null。between 含上下限；多選 in 表示任一交集；多選 eq 忽略順序。',
    semantics:'空值為 null、undefined、空字串或空陣列，0 與 false 不是空值。數字需有限值；日期需有效 ISO 日期。條件讀取隱藏欄位的保留值；不改動 required、disabled 或驗證規則。',
    lifecycle:'建立時立即檢查條件／循環相依並評估。input/change 自動評估；form.reset 後自動評估。程式載入記錄或取消還原後呼叫 evaluate()。destroy() 還原原始顯示狀態並解除事件。',
    onChange:'可選 ({values,visibility}) 通知；不應在回呼內遞迴呼叫 evaluate。'},
  usageExample:`import {createConditionalField} from './components/conditional-field/conditional-field.js';
const controller=createConditionalField({form,fields:{
  mode:{type:'dropdown'}, note:{type:'text',container:form.querySelector('[data-note]')}
},rules:[{target:'note',when:{field:'mode',op:'eq',value:'extended'}}]});
// 載入／取消還原：先由應用程式填回所有欄位值，再呼叫 controller.evaluate()。
// form.reset() 會自動重新評估；移除表單前呼叫 controller.destroy()。`,
  demoUrl:'/demos/demo_erp/conditional-field.html'});
