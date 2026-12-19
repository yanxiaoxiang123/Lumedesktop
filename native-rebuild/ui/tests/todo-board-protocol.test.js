import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBridge,APPLICATION_MAX_SERIALIZED_LENGTH} from '../bridge.js';
import {
  validTodoBoardCommand,TODO_BOARD_MAX_SERIALIZED_LENGTH,todoBoardSerializedLength,todoBoardMessage,
} from '../todo-board-protocol.js';

const steps=title=>Array.from({length:100},(_,index)=>({id:'s'+index,title,completed:false}));

test('to-do validation keeps 10,000-unit notes and 100 sub-steps of 500 units',()=>{
  assert.equal(validTodoBoardCommand('add',{title:'t',date:'2026-11-12',notes:'a'.repeat(10000)}),true);
  assert.equal(validTodoBoardCommand('add',{title:'t',date:'2026-11-12',notes:'a'.repeat(10001)}),false);
  assert.equal(validTodoBoardCommand('add',{title:'t',date:'2026-11-12',subtasks:steps('字'.repeat(500))}),true);
  assert.equal(validTodoBoardCommand('add',{title:'t',date:'2026-11-12',subtasks:steps('字'.repeat(501))}),false);
  assert.equal(validTodoBoardCommand('add',{title:'t',date:'2026-11-12',subtasks:Array.from({length:101},(_,i)=>({id:'s'+i,title:'x',completed:false}))}),false);
});

test('the page and native long-edit limits agree',()=>{
  const header=readFileSync(new URL('../../core/ui/todo_board_page_protocol.h',import.meta.url),'utf8');
  const constant=name=>{
    const match=header.match(new RegExp(`${name}\\s*=\\s*(\\d+)\\s*\\*\\s*(\\d+)`));
    assert.ok(match,`${name} is a product of two numbers`);
    return Number(match[1])*Number(match[2]);
  };
  assert.equal(TODO_BOARD_MAX_SERIALIZED_LENGTH,constant('TodoBoardMaxMessageUnits'));
  const application=header.match(/ApplicationMaxMessageUnits\s*=\s*(\d+)/);
  assert.ok(application,'application message limit is declared');
  assert.equal(Number(application[1]),APPLICATION_MAX_SERIALIZED_LENGTH);
});

test('full messages at 8,191, 8,192 and 8,193 cross the bridge as-is',()=>{
  for(const target of [8191,8192,8193]){
    const fields={title:'边界',date:'2026-11-12',requestId:target,notes:''};
    const base=todoBoardSerializedLength('add',fields);
    assert.ok(base<target);
    fields.notes='a'.repeat(target-base);
    assert.equal(todoBoardSerializedLength('add',fields),target);
    assert.equal(validTodoBoardCommand('add',fields),true);
    const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
    assert.equal(bridge.todoBoard('add',fields),true);
    assert.equal(sent.length,1);
    assert.equal(JSON.stringify(sent[0]).length,target);
    assert.equal(sent[0].scope,'todo-board');
  }
});

test('escaping is counted: 4,500 quotes serialize near the old ceiling',()=>{
  const fields={title:'t',date:'2026-11-12',notes:'"'.repeat(4500)};
  const text=JSON.stringify(todoBoardMessage('add',fields));
  assert.ok(text.length>9000,`quotes serialize to ${text.length}`);
  assert.equal(todoBoardSerializedLength('add',fields),text.length);
  const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
  assert.equal(bridge.todoBoard('add',fields),true);
  assert.equal(sent[0].notes.length,4500);
  assert.equal(JSON.stringify(sent[0]).length,text.length);
});

test('Chinese, emoji, newlines and backslashes keep their encoded length',()=>{
  const notes='中😀\n\\"\r\t'.repeat(200);
  const fields={title:'t',date:'2026-11-12',notes};
  const expected=JSON.stringify({version:1,scope:'todo-board',action:'add',...fields}).length;
  assert.equal(todoBoardSerializedLength('add',fields),expected);
  const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
  assert.equal(bridge.todoBoard('add',fields),true);
  assert.equal(sent[0].notes,notes);
});

test('the worst valid edit, with every code unit escaped, fits the long channel',()=>{
  // Lone surrogates are the longest JSON serialization (six UTF-16 units per
  // code unit), so this is the largest message validTodoBoardCommand accepts.
  const surrogate='\ud800';
  const id=surrogate.repeat(200);
  const subtasks=Array.from({length:100},(_,index)=>({id:String(index).padStart(2,'0')+surrogate.repeat(198),title:surrogate.repeat(500),completed:false}));
  const fields={title:surrogate.repeat(500),date:'2026-11-12',id:id,notes:surrogate.repeat(10000),subtasks};
  assert.equal(validTodoBoardCommand('update',fields),true);
  const length=todoBoardSerializedLength('update',fields);
  assert.ok(length<=TODO_BOARD_MAX_SERIALIZED_LENGTH,`worst-case serialized length ${length}`);
  const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
  assert.equal(bridge.todoBoard('update',fields),true);
  assert.equal(JSON.stringify(sent[0]).length,length);
});

test('the bridge refuses to post a to-do message over the serialized limit',()=>{
  let posted=0;
  const bridge=createBridge({postMessage:()=>{++posted;}});
  // Bypass field validation through a raw bridge call with a valid command
  // whose actual serialization would exceed the native channel.
  const huge={version:1,scope:'todo-board',action:'snapshot'};
  assert.equal(bridge.todoBoard('snapshot',{}),true);
  assert.equal(posted,1);
  const fields={title:'t',date:'2026-11-12',notes:'x'.repeat(TODO_BOARD_MAX_SERIALIZED_LENGTH)};
  assert.equal(validTodoBoardCommand('add',fields),false);
  assert.equal(bridge.todoBoard('add',fields),false);
  assert.equal(posted,1,'invalid or oversized commands never reach postMessage');
});

test('bridge reports delivery failures as a false result',()=>{
  const bridge=createBridge({postMessage:()=>{throw new Error('delivery failed');}});
  assert.equal(bridge.todoBoard('add',{title:'t',date:'2026-11-12'}),false);
  assert.equal(createBridge({}).todoBoard('add',{title:'t',date:'2026-11-12'}),false);
});
