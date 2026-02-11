import test from "node:test";
import assert from "node:assert/strict";
import DataSyncService from "../services/DataSync.js";

const createFakeConnection = () => {
  const state = {
    models: {},
    modelCalls: [],
  };

  return {
    models: state.models,
    modelNames() {
      return Object.keys(state.models);
    },
    model(name, schema) {
      state.modelCalls.push(name);
      if (state.models[name]) {
        throw new Error(`OverwriteModelError: ${name}`);
      }
      state.models[name] = { modelName: name, schema };
      return state.models[name];
    },
    get modelCalls() {
      return state.modelCalls;
    },
  };
};

test("DataSync registerEmployeeModels is idempotent", () => {
  const employeeDB = createFakeConnection();
  const context = { employeeDB, employeeModels: {} };

  DataSyncService.prototype.registerEmployeeModels.call(context);
  assert.equal(employeeDB.modelCalls.length, 3);
  assert.ok(context.employeeModels.Employee);
  assert.ok(context.employeeModels.FullTrackingParameters);
  assert.ok(context.employeeModels.Session);

  const firstEmployeeModel = context.employeeModels.Employee;
  DataSyncService.prototype.registerEmployeeModels.call(context);

  assert.equal(employeeDB.modelCalls.length, 3);
  assert.equal(context.employeeModels.Employee, firstEmployeeModel);
});
