import {expect, it, vi} from 'vitest';
import {canvas} from './canvas';
import {Resources} from './resources';
import {Surfaces} from './surfaces';

it('measures text without changing state and draws circular paths',()=>{
 const resources=new Resources(new AbortController().signal);
 const surfaces=new Surfaces(resources);
 const ctx={arc:vi.fn(),measureText:()=>({width:42}),save:vi.fn(),restore:vi.fn(),textAlign:'left'};
 vi.spyOn(surfaces,'context2d').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
 const api=canvas(surfaces,resources);
 expect(api.measureText(1,'16px sans-serif','Hello')).toBe(42);
 expect(ctx.restore).toHaveBeenCalledOnce();
 const center={x:1,y:2};
 api.draw(1,[{tag:'circle',val:{center,radius:5}},{tag:'arc',val:{center,radius:2,start:0,end:1,counterclockwise:true}},{tag:'text-align',val:'center'}]);
 expect(ctx.arc).toHaveBeenCalledWith(1,2,5,0,Math.PI*2);
 expect(ctx.arc).toHaveBeenCalledWith(1,2,2,0,1,true);
 expect(ctx.textAlign).toBe('center');
});
